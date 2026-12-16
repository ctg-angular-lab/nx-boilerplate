import { IDayAvailability, ISlotDisplay } from '@nx-boilerplate/api-interfaces';
import { formatDateYMD, getColombiaNow, removeDiacritics } from '@nx-boilerplate/utils';
import {
  DashboardSlotStatus,
  DOCTOR_COLOR_THEMES,
  IDashboardDoctor,
  IDashboardDoctorCell,
  IDashboardMonthlyKpis,
  IDashboardTimeRow,
  IDashboardWeeklyKpis,
  INextAvailableSlot,
  IOverlayGeometry,
} from '../models/dashboard.models';

export const CASCADE_WIDTHS: readonly number[] = [100, 65, 50, 35];

const DIAS_SEMANA_MAP: Record<number, string> = {
  0: 'DOMINGO',
  1: 'LUNES',
  2: 'MARTES',
  3: 'MIERCOLES',
  4: 'JUEVES',
  5: 'VIERNES',
  6: 'SABADO',
};

const SLOT_STATUS_PRIORITY: Record<string, number> = {
  CONFIRMED: 4,
  TENTATIVE: 3,
  BLOCKED_PERSONAL: 2,
  AVAILABLE: 1,
};

/**
 * Calcula la geometría de cascada (anchos, left y z-index) para hasta 4 capas
 */
export function calculateOverlayGeometry(
  layerIndex: number,
  totalLayers: number
): IOverlayGeometry {
  const safeIndex = Math.max(0, Math.min(layerIndex, CASCADE_WIDTHS.length - 1));
  const widthPercent = CASCADE_WIDTHS[safeIndex];
  const leftPercent = 100 - widthPercent;

  return {
    layerIndex: safeIndex,
    totalLayers: Math.min(totalLayers, CASCADE_WIDTHS.length),
    widthPercent,
    leftPercent,
    zIndex: (safeIndex + 1) * 10,
  };
}

/**
 * Extrae minutos desde las 00:00 a partir de una hora en formato 'HH:mm'
 */
export function timeStringToMinutes(timeStr: string): number {
  if (!timeStr) return 0;
  const parts = timeStr.trim().split(':');
  const hours = parseInt(parts[0], 10) || 0;
  const minutes = parseInt(parts[1], 10) || 0;
  return hours * 60 + minutes;
}

/**
 * Extrae minutos desde las 00:00 (en la zona horaria local del navegador) a partir de una fecha ISO UTC, ISO local o string 'HH:mm'
 */
export function isoOrTimeToMinutes(value: string): number {
  if (!value) return 0;
  if (value.includes('T')) {
    const timePart = value.split('T')[1] || '';
    const hasExplicitTz =
      timePart.endsWith('Z') ||
      timePart.endsWith('z') ||
      /[+-]\d{2}:?\d{2}$/.test(timePart);

    if (hasExplicitTz) {
      const parsed = new Date(value);
      if (!Number.isNaN(parsed.getTime())) {
        return parsed.getHours() * 60 + parsed.getMinutes();
      }
    }
    return timeStringToMinutes(timePart);
  }
  return timeStringToMinutes(value);
}

function formatMinutesHHmm(totalMinutes: number): string {
  const normalized = ((totalMinutes % 1440) + 1440) % 1440;
  const hours = Math.floor(normalized / 60);
  const mins = normalized % 60;
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
}

/**
 * Convierte una hora (string 'HH:mm' o ISO) a formato 12 horas con sufijo am/pm (ej: '9:00 am', '2:30 pm')
 */
export function formatTime12h(timeStr: string): string {
  if (!timeStr) return '';
  const totalMinutes = isoOrTimeToMinutes(timeStr);
  const hours24 = Math.floor(totalMinutes / 60) % 24;
  const minutes = totalMinutes % 60;
  const period = hours24 >= 12 ? 'pm' : 'am';
  const hours12 = hours24 % 12 || 12;
  const minutesPadded = minutes.toString().padStart(2, '0');
  return `${hours12}:${minutesPadded} ${period}`;
}

/**
 * Determina si una fecha corresponde a un día laborable del profesional
 */
export function isDoctorWorkingOnDate(
  targetDate: Date,
  diasLaborales?: readonly string[],
  dayAvailability?: IDayAvailability
): boolean {
  if (dayAvailability && typeof dayAvailability.isWorkingDay === 'boolean') {
    return dayAvailability.isWorkingDay;
  }
  if (!diasLaborales || diasLaborales.length === 0) {
    return true;
  }
  const dayEnumName = DIAS_SEMANA_MAP[targetDate.getDay()];
  const normalized = diasLaborales.map((d) => removeDiacritics(d).toUpperCase().trim());
  return normalized.includes(dayEnumName);
}

/**
 * Resuelve la etiqueta legible de un estado de bloque
 */
export function getStatusLabel(status: DashboardSlotStatus): string {
  switch (status) {
    case 'CONFIRMED':
      return 'Confirmada';
    case 'SCHEDULED':
      return 'Agendada';
    case 'BLOCKED':
      return 'Bloqueado';
    case 'LUNCH':
      return 'Almuerzo';
    case 'AVAILABLE':
      return 'Disponible';
    case 'OUT_OF_HOURS':
    default:
      return 'Fuera de horario';
  }
}

/**
 * Proyecta los horarios e intervalos de los médicos activos sobre filas de 30 minutos (desde 08:00, extendiendo si hay citas posteriores a 18:00)
 */
export function buildTimeGridRows(
  selectedDate: Date,
  activeDoctors: readonly IDashboardDoctor[],
  availabilityByCedula: Record<string, IDayAvailability[]>
): readonly IDashboardTimeRow[] {
  const selectedDateStr = formatDateYMD(selectedDate);
  const visibleDoctors = activeDoctors.slice(0, 4);
  const totalLayers = visibleDoctors.length;

  const gridStartMinute = 8 * 60; // 08:00
  let gridEndMinute = 18 * 60; // 18:00 (última fila por defecto: 17:30)

  // Extender el fin de la grilla dinámicamente si algún slot ocupado supera las 18:00
  for (const doctor of visibleDoctors) {
    const days = availabilityByCedula[doctor.cedula] || [];
    const currentDay = days.find((d) => d.date === selectedDateStr);
    if (currentDay?.slots) {
      for (const slot of currentDay.slots) {
        if (slot.status === 'AVAILABLE') continue;
        const slotEnd = isoOrTimeToMinutes(slot.endTime);
        if (slotEnd > gridEndMinute) {
          gridEndMinute = slotEnd;
        }
      }
    }
  }
  // Redondear hacia arriba a múltiplo de 30 min (máx. 24:00)
  gridEndMinute = Math.min(24 * 60, Math.ceil(gridEndMinute / 30) * 30);

  const isBookedSlot = (slot: ISlotDisplay): boolean =>
    slot.status === 'CONFIRMED' ||
    slot.status === 'TENTATIVE' ||
    slot.status === 'BLOCKED_PERSONAL';

  const buildBookedCell = (
    doctor: IDashboardDoctor,
    layerIndex: number,
    geometry: IOverlayGeometry,
    matchedSlot: ISlotDisplay,
    rowStart: number,
    isContinuation: boolean
  ): IDashboardDoctorCell => {
    const slotStart = isoOrTimeToMinutes(matchedSlot.startTime);
    const slotEnd = isoOrTimeToMinutes(matchedSlot.endTime);
    const computedDuration =
      typeof matchedSlot.durationMinutes === 'number' && matchedSlot.durationMinutes > 0
        ? matchedSlot.durationMinutes
        : Math.max(5, slotEnd - slotStart);

    const hasIsoRange =
      Boolean(matchedSlot.startTime?.includes('T')) && Boolean(matchedSlot.endTime?.includes('T'));
    const localizedRangeLabel = hasIsoRange
      ? `${formatMinutesHHmm(slotStart)} - ${formatMinutesHHmm(slotEnd)}`
      : matchedSlot.display;

    const topOffsetPercent =
      isContinuation || slotStart <= rowStart
        ? 0
        : Math.round(((slotStart - rowStart) / 30) * 1000) / 10;

    let status: DashboardSlotStatus;
    let procedureTitle: string | undefined = undefined;
    let durationMinutes: number | undefined = undefined;
    let timeRangeLabel: string | undefined = undefined;
    let spanRatio = 1;

    if (matchedSlot.status === 'CONFIRMED') {
      status = 'CONFIRMED';
      procedureTitle = matchedSlot.title;
      durationMinutes = computedDuration;
      timeRangeLabel = localizedRangeLabel;
      spanRatio = isContinuation ? 1 : Math.max(0.5, computedDuration / 30);
    } else if (matchedSlot.status === 'TENTATIVE') {
      status = 'SCHEDULED';
      procedureTitle = matchedSlot.title;
      durationMinutes = computedDuration;
      timeRangeLabel = localizedRangeLabel;
      spanRatio = isContinuation ? 1 : Math.max(0.5, computedDuration / 30);
    } else if (matchedSlot.title?.toLowerCase() === 'almuerzo') {
      status = 'LUNCH';
    } else {
      status = 'BLOCKED';
      procedureTitle = matchedSlot.title;
      durationMinutes = computedDuration;
      timeRangeLabel = localizedRangeLabel;
      spanRatio = isContinuation ? 1 : Math.max(0.5, computedDuration / 30);
    }

    const patient = matchedSlot.patient;
    const patientName = patient
      ? `${patient.nombre} ${patient.apellidos}`.trim()
      : undefined;

    return {
      doctorCedula: doctor.cedula,
      doctorName: doctor.fullName,
      doctorInitials: doctor.initials,
      specialty: doctor.profesion || 'General',
      colorCssVar: doctor.colorTheme.cssVar,
      isPrimary: layerIndex === 0,
      status,
      statusLabel: getStatusLabel(status),
      procedureTitle,
      patientName,
      patient,
      startTime: matchedSlot.startTime,
      endTime: matchedSlot.endTime,
      colorId: matchedSlot.colorId,
      durationMinutes,
      timeRangeLabel,
      spanRatio,
      topOffsetPercent,
      slotStartMinutes: slotStart,
      slotEndMinutes: slotEnd,
      isContinuation,
      geometry,
    };
  };

  const rows: IDashboardTimeRow[] = [];
  for (let minute = gridStartMinute; minute < gridEndMinute; minute += 30) {
    const hours = Math.floor(minute / 60);
    const mins = minute % 60;
    const timeLabel = `${hours.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}`;
    const rowStart = minute;
    const rowEnd = minute + 30;

    const layers: IDashboardDoctorCell[] = [];

    visibleDoctors.forEach((doctor, layerIndex) => {
      const geometry = calculateOverlayGeometry(layerIndex, totalLayers);
      const days = availabilityByCedula[doctor.cedula] || [];
      const currentDayAvailability = days.find((d) => d.date === selectedDateStr);

      const horario = doctor.horarioTrabajo;
      const docWorkStart = horario?.horaInicio ? timeStringToMinutes(horario.horaInicio) : 8 * 60;
      const docWorkEnd = horario?.horaFin ? timeStringToMinutes(horario.horaFin) : 18 * 60;

      const lunchStart = horario?.recesoAlmuerzo?.inicio
        ? timeStringToMinutes(horario.recesoAlmuerzo.inicio)
        : null;
      const lunchEnd = horario?.recesoAlmuerzo?.fin
        ? timeStringToMinutes(horario.recesoAlmuerzo.fin)
        : null;

      // Evaluar si el día y la hora están dentro de la jornada laboral del profesional
      const isWorkingDay = isDoctorWorkingOnDate(
        selectedDate,
        horario?.diasLaborales,
        currentDayAvailability
      );
      const isWorkingHour = isWorkingDay && rowStart >= docWorkStart && rowEnd <= docWorkEnd;

      // Evaluar si cae en receso de almuerzo
      const isLunch =
        lunchStart !== null &&
        lunchEnd !== null &&
        Math.max(rowStart, lunchStart) < Math.min(rowEnd, lunchEnd);

      const daySlots = currentDayAvailability?.slots ?? [];
      const bookedSlotsStartingHere = daySlots
        .filter((slot) => {
          if (!isBookedSlot(slot)) return false;
          const slotStart = isoOrTimeToMinutes(slot.startTime);
          const slotEnd = isoOrTimeToMinutes(slot.endTime);
          if (slotEnd <= slotStart) return false;
          if (rowStart === gridStartMinute && slotStart < gridStartMinute && slotEnd > gridStartMinute) {
            return true;
          }
          return slotStart >= rowStart && slotStart < rowEnd;
        })
        .sort((a, b) => {
          const diff = isoOrTimeToMinutes(a.startTime) - isoOrTimeToMinutes(b.startTime);
          if (diff !== 0) return diff;
          return (SLOT_STATUS_PRIORITY[b.status] || 0) - (SLOT_STATUS_PRIORITY[a.status] || 0);
        });

      // 1. Proyectar TODAS las citas (CONFIRMED/TENTATIVE/BLOCKED) que inician en esta fila en su minuto exacto
      if (bookedSlotsStartingHere.length > 0 && !isLunch) {
        for (const booked of bookedSlotsStartingHere) {
          layers.push(buildBookedCell(doctor, layerIndex, geometry, booked, rowStart, false));
        }
        return;
      }

      // 2. Si no inicia una nueva cita aquí, verificar si una cita previa sigue ocupando esta fila
      const continuingBookedSlot = daySlots
        .filter((slot) => {
          if (!isBookedSlot(slot)) return false;
          const slotStart = isoOrTimeToMinutes(slot.startTime);
          const slotEnd = isoOrTimeToMinutes(slot.endTime);
          return slotStart < rowStart && slotEnd > rowStart;
        })
        .sort((a, b) => (SLOT_STATUS_PRIORITY[b.status] || 0) - (SLOT_STATUS_PRIORITY[a.status] || 0))[0];

      if (continuingBookedSlot && !isLunch) {
        layers.push(
          buildBookedCell(doctor, layerIndex, geometry, continuingBookedSlot, rowStart, true)
        );
        return;
      }

      // 3. Sin citas activas en esta fila: evaluar fuera de horario, almuerzo o disponible
      let status: DashboardSlotStatus = 'AVAILABLE';
      let startTime: string | undefined = undefined;
      let endTime: string | undefined = undefined;
      let colorId: string | null | undefined = undefined;
      let durationMinutes: number | undefined = undefined;
      let timeRangeLabel: string | undefined = undefined;

      if (!isWorkingHour) {
        status = 'OUT_OF_HOURS';
      } else if (isLunch) {
        status = 'LUNCH';
      } else if (daySlots.length > 0) {
        const availableSlot = daySlots.find((slot) => {
          if (slot.status !== 'AVAILABLE') return false;
          const slotStart = isoOrTimeToMinutes(slot.startTime);
          const slotEnd = isoOrTimeToMinutes(slot.endTime);
          return Math.max(rowStart, slotStart) < Math.min(rowEnd, slotEnd);
        });
        if (availableSlot) {
          const slotStart = isoOrTimeToMinutes(availableSlot.startTime);
          const slotEnd = isoOrTimeToMinutes(availableSlot.endTime);
          startTime = availableSlot.startTime;
          endTime = availableSlot.endTime;
          colorId = availableSlot.colorId;
          durationMinutes =
            typeof availableSlot.durationMinutes === 'number' && availableSlot.durationMinutes > 0
              ? availableSlot.durationMinutes
              : Math.max(5, slotEnd - slotStart);
          timeRangeLabel = availableSlot.display;
        }
      }

      layers.push({
        doctorCedula: doctor.cedula,
        doctorName: doctor.fullName,
        doctorInitials: doctor.initials,
        specialty: doctor.profesion || 'General',
        colorCssVar: doctor.colorTheme.cssVar,
        isPrimary: layerIndex === 0,
        status,
        statusLabel: getStatusLabel(status),
        startTime,
        endTime,
        colorId,
        durationMinutes,
        timeRangeLabel,
        spanRatio: 1,
        topOffsetPercent: 0,
        slotStartMinutes: rowStart,
        slotEndMinutes: rowEnd,
        isContinuation: false,
        geometry,
      });
    });

    rows.push({
      timeLabel,
      startMinutes: rowStart,
      endMinutes: rowEnd,
      layers,
    });
  }

  return rows;
}

/**
 * Busca hasta `maxCount` próximos turnos disponibles en el mes con metadatos completos
 */
export function findNextAvailableSlots(
  monthlyAvailability: readonly IDayAvailability[] | undefined,
  referenceDate: Date = getColombiaNow(),
  maxCount = 3
): readonly INextAvailableSlot[] {
  if (!monthlyAvailability || monthlyAvailability.length === 0) {
    return [];
  }

  const todayStr = formatDateYMD(referenceDate);
  const currentMinutes = referenceDate.getHours() * 60 + referenceDate.getMinutes();

  // Ordenar días cronológicamente
  const sortedDays = [...monthlyAvailability].sort((a, b) => a.date.localeCompare(b.date));
  const results: INextAvailableSlot[] = [];

  for (const day of sortedDays) {
    if (day.date < todayStr || !day.slots || day.slots.length === 0) continue;

    const isToday = day.date === todayStr;
    const [year, month, d] = day.date.split('-');
    const sortedSlots = [...day.slots].sort(
      (a, b) => isoOrTimeToMinutes(a.startTime) - isoOrTimeToMinutes(b.startTime)
    );

    for (const slot of sortedSlots) {
      if (slot.status !== 'AVAILABLE' || slot.isBookable !== true) continue;
      if (isToday) {
        const slotMinutes = isoOrTimeToMinutes(slot.startTime);
        if (slotMinutes <= currentMinutes) continue;
      }

      const timeStr = formatTime12h(slot.startTime);
      const label = timeStr ? `${d}/${month}/${year} - ${timeStr}` : `${d}/${month}/${year}`;
      results.push({
        label,
        date: day.date,
        startTime: slot.startTime,
        endTime: slot.endTime,
        display: slot.display || timeStr,
      });

      if (results.length >= maxCount) {
        return results;
      }
    }
  }

  return results;
}

/**
 * Busca hasta `maxCount` próximos turnos disponibles en el mes y los formatea en DD/MM/YYYY - h:mm a
 */
export function findNextAvailableDates(
  monthlyAvailability: readonly IDayAvailability[] | undefined,
  referenceDate: Date = getColombiaNow(),
  maxCount = 3
): readonly string[] {
  const slots = findNextAvailableSlots(monthlyAvailability, referenceDate, maxCount);
  return slots.length > 0 ? slots.map((s) => s.label) : ['Sin Cupos este mes'];
}

/**
 * Busca la fecha del próximo turno disponible en el mes y la formatea en DD/MM/YYYY - h:mm a
 */
export function findNextAvailableDate(
  monthlyAvailability: readonly IDayAvailability[] | undefined,
  referenceDate: Date = getColombiaNow()
): string {
  return findNextAvailableDates(monthlyAvailability, referenceDate, 1)[0] ?? 'Sin Cupos este mes';
}

/**
 * Computa la sumatoria de citas confirmadas y agendadas para el mes completo de la fecha activa
 * con títulos contextuales adaptados al mes.
 */
export function computeMonthlyKpis(
  monthlyAvailability: readonly IDayAvailability[] | undefined,
  activeDate: Date,
  now: Date = getColombiaNow()
): IDashboardMonthlyKpis {
  const d = activeDate || new Date();
  const rawMonthName = new Intl.DateTimeFormat('es-CO', { month: 'long' }).format(d);
  const monthName = rawMonthName.charAt(0).toUpperCase() + rawMonthName.slice(1);
  const monthYearLabel = `${monthName} ${d.getFullYear()}`;

  let confirmedCount = 0;
  let scheduledCount = 0;
  let cancelledCount = 0;

  if (monthlyAvailability && monthlyAvailability.length > 0) {
    for (const day of monthlyAvailability) {
      if (typeof day.cancelledCount === 'number' && day.cancelledCount > 0) {
        cancelledCount += day.cancelledCount;
      }
      if (!day.slots) continue;
      for (const slot of day.slots) {
        if (slot.status === 'CONFIRMED') {
          confirmedCount++;
        } else if (slot.status === 'TENTATIVE') {
          scheduledCount++;
        } else if (slot.status === 'CANCELLED') {
          cancelledCount++;
        }
      }
    }
  }

  const nextAvailableSlots = findNextAvailableSlots(monthlyAvailability, now, 3);
  const nextAvailableDates =
    nextAvailableSlots.length > 0
      ? nextAvailableSlots.map((s) => s.label)
      : ['Sin Cupos este mes'];
  const nextAvailableDate = nextAvailableDates[0] ?? 'Sin Cupos este mes';

  return {
    confirmedCount,
    scheduledCount,
    cancelledCount,
    monthName,
    monthYearLabel,
    reportTitle: `Reporte de citas de ${monthName} del ${d.getFullYear()}`,
    confirmedTitle: `Citas de ${monthName} Confirmadas`,
    scheduledTitle: `Citas de ${monthName} Agendadas`,
    nextAvailableDate,
    nextAvailableDates,
    nextAvailableSlots,
    weekRangeLabel: monthYearLabel,
  };
}

/**
 * Computa la sumatoria de citas confirmadas y agendadas para la semana del médico activo (retrocompatibilidad)
 */
export function computeWeeklyKpis(
  weeklyAvailability: readonly IDayAvailability[] | undefined,
  weekRangeLabel = 'Esta semana'
): IDashboardWeeklyKpis {
  let confirmedCount = 0;
  let scheduledCount = 0;
  let cancelledCount = 0;

  if (weeklyAvailability && weeklyAvailability.length > 0) {
    for (const day of weeklyAvailability) {
      if (typeof day.cancelledCount === 'number' && day.cancelledCount > 0) {
        cancelledCount += day.cancelledCount;
      }
      if (!day.slots) continue;
      for (const slot of day.slots) {
        if (slot.status === 'CONFIRMED') {
          confirmedCount++;
        } else if (slot.status === 'TENTATIVE') {
          scheduledCount++;
        } else if (slot.status === 'CANCELLED') {
          cancelledCount++;
        }
      }
    }
  }

  return {
    confirmedCount,
    scheduledCount,
    cancelledCount,
    monthName: 'Mes',
    monthYearLabel: weekRangeLabel,
    reportTitle: 'Reporte de citas',
    confirmedTitle: 'Citas Confirmadas',
    scheduledTitle: 'Citas Agendadas',
    nextAvailableDate: 'Sin Cupos este mes',
    nextAvailableDates: ['Sin Cupos este mes'],
    nextAvailableSlots: [],
    weekRangeLabel,
  };
}

/**
 * Genera iniciales a partir de nombres y apellidos
 */
export function extractInitials(nombres: string, apellidos: string): string {
  const n = (nombres || '').trim().charAt(0).toUpperCase();
  const a = (apellidos || '').trim().charAt(0).toUpperCase();
  return `${n}${a}` || 'MD';
}

/**
 * Asigna un tema de color determinista a partir del índice o cédula
 */
export function assignDoctorColorTheme(index: number): typeof DOCTOR_COLOR_THEMES[number] {
  const safeIdx = Math.abs(index) % DOCTOR_COLOR_THEMES.length;
  return DOCTOR_COLOR_THEMES[safeIdx];
}
