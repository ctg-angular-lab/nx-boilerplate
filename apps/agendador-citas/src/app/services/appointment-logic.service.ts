import {
  Injectable,
  inject,
  signal,
  computed,
  DestroyRef,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  Observable,
  Subject,
  catchError,
  map,
  of,
  switchMap,
  tap,
  throwError,
} from 'rxjs';
import { ApiClientService, SessionStateService } from '@nx-boilerplate/data-access';
import {
  IApiResponse,
  IAreaCode,
  ICreateAppointmentBody,
  ICreatePatientRequest,
  IDayAvailability,
  ISlotDisplay,
  IPatientHistory,
  IProcedure,
  IProfessionalSummary,
  CalendarDay,
  TimeSlot,
  SlotStatus,
  CONTROL_PROCEDURE_ID,
} from '@nx-boilerplate/api-interfaces';
import {
  getColombiaToday,
  normalizeDate,
  formatDateYMD,
  getWeekSchedule,
} from '@nx-boilerplate/utils';
import {
  AGENDADOR_TABS,
  AgendadorTabId,
  IBookingContext,
  IPreselectedSlot,
} from '../models/booking.models';

interface CalendarFetchRequest {
  doctorEmail: string;
  doctorCedula?: string;
  offset: number;
  autoExpand?: boolean;
}

@Injectable({
  providedIn: 'root',
})
export class AppointmentLogicService {
  private readonly apiClient = inject(ApiClientService);
  private readonly sessionState = inject(SessionStateService);
  private readonly destroyRef = inject(DestroyRef);

  /**
   * Pipeline reactivo de consultas de calendario para evitar condiciones de carrera (switchMap)
   */
  readonly #calendarFetch$ = new Subject<CalendarFetchRequest>();

  /**
   * Notifica a los componentes cuando una cita ha sido confirmada exitosamente
   */
  readonly #bookingSuccess$ = new Subject<void>();
  public readonly bookingSuccess$ = this.#bookingSuccess$.asObservable();

  /**
   * Identificador de la pestaña activa en el orquestador principal
   * SSOT centralizado en el servicio.
   */
  readonly #activeTab = signal<AgendadorTabId>(AGENDADOR_TABS.FORM);
  public readonly activeTab = this.#activeTab.asReadonly();

  /**
   * Contexto del flujo de agendamiento en curso (paciente, procedimiento y doctor seleccionado en el stepper)
   */
  readonly #bookingContext = signal<IBookingContext | null>(null);
  public readonly bookingContext = this.#bookingContext.asReadonly();

  /**
   * Horario y profesional preseleccionados al navegar desde el Dashboard hacia el Stepper
   */
  readonly #preselectedSlot = signal<IPreselectedSlot | null>(null);
  public readonly preselectedSlot = this.#preselectedSlot.asReadonly();

  /**
   * Indica reactivamente si la aplicación se encuentra en modo agendamiento guiado
   */
  public readonly isBookingMode = computed(() => this.#bookingContext() !== null);

  /**
   * Estado reactivo interno para el historial del paciente consultado
   */
  private readonly _patientHistory = signal<IPatientHistory | null>(null);

  /**
   * Signal público de solo lectura para consumo directo en templates y componentes.
   */
  readonly patientHistory = this._patientHistory.asReadonly();

  /**
   * Indica si el paciente consultado en el paso 1 no existe en el sistema y requiere registro
   */
  readonly #isNewPatient = signal<boolean>(false);
  public readonly isNewPatient = this.#isNewPatient.asReadonly();

  /**
   * Catálogo de procedimientos médicos cargados desde MongoDB Atlas
   */
  private readonly _procedures = signal<IProcedure[]>([]);
  readonly procedures = this._procedures.asReadonly();

  /**
   * Offset de semana respecto a la semana actual de Colombia (0 = actual, 1 = próxima, ...)
   * SSOT: Gestionado centralizadamente en el servicio.
   */
  readonly #currentWeekOffset = signal<number>(0);
  public readonly currentWeekOffset = this.#currentWeekOffset.asReadonly();

  /**
   * Estado de carga de la disponibilidad semanal del calendario
   */
  readonly #isLoadingCalendar = signal<boolean>(false);
  public readonly isLoadingCalendar = this.#isLoadingCalendar.asReadonly();

  /**
   * Mensaje de error o advertencia en caso de que no haya disponibilidad cercana
   */
  readonly #calendarError = signal<string | null>(null);
  public readonly calendarError = this.#calendarError.asReadonly();

  /**
   * Estado reactivo para la disponibilidad semanal del calendario (Sincronizado con API)
   */
  readonly #weekDays = signal<CalendarDay[]>([]);
  public readonly weekDays = this.#weekDays.asReadonly();

  /**
   * Estado reactivo interno para el profesional médico activo en el calendario
   */
  readonly #activeProfessional = signal<IProfessionalSummary | null>(null);
  public readonly activeProfessional = this.#activeProfessional.asReadonly();

  /**
   * Catálogo de profesionales médicos disponibles para selección
   */
  readonly #availableProfessionals = signal<IProfessionalSummary[]>([]);
  public readonly availableProfessionals = this.#availableProfessionals.asReadonly();

  /**
   * Catálogo de códigos de área telefónicos e indicativos internacionales
   */
  readonly #areaCodes = signal<IAreaCode[]>([]);
  public readonly areaCodes = this.#areaCodes.asReadonly();

  constructor() {
    this.sessionState.loggedOut$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.resetState());

    this.loadProcedures();
    this.fetchActiveProfessionals();
    this.fetchAreaCodes();

    // Sincronización reactiva con switchMap para cancelar consultas anteriores y evitar condiciones de carrera
    const sub = this.#calendarFetch$
      .pipe(
        switchMap((req) => {
          this.#isLoadingCalendar.set(true);
          this.#calendarError.set(null);

          if (req.autoExpand) {
            return this.#searchAvailableWeek(req.doctorEmail, 0, req.doctorCedula);
          } else {
            return this.#fetchWeekData(req.doctorEmail, req.offset, req.doctorCedula);
          }
        })
      )
      .subscribe({
        next: ({ calendarDays, offset, hasAvailable }) => {
          this.#weekDays.set(calendarDays);
          this.#currentWeekOffset.set(offset);
          this.#isLoadingCalendar.set(false);

          if (!hasAvailable && offset >= 3) {
            this.#calendarError.set(
              'No se encontraron turnos disponibles para las próximas 4 semanas con este profesional.'
            );
          } else {
            this.#calendarError.set(null);
          }
        },
        error: (err) => {
          console.error('Error en pipeline de disponibilidad del calendario:', err);
          this.#isLoadingCalendar.set(false);
          this.#calendarError.set('Ocurrió un error al cargar la disponibilidad.');
        },
      });

    this.destroyRef.onDestroy(() => sub.unsubscribe());
  }

  /**
   * Avanza una semana en el calendario
   */
  nextWeek(): void {
    const doctor = this.#activeProfessional();
    if (!doctor?.email) return;
    const targetOffset = this.#currentWeekOffset() + 1;
    this.#calendarFetch$.next({
      doctorEmail: doctor.email,
      doctorCedula: doctor.cedula,
      offset: targetOffset,
      autoExpand: false,
    });
  }

  /**
   * Retrocede una semana (impide ir antes de la semana actual)
   */
  previousWeek(): void {
    const doctor = this.#activeProfessional();
    if (!doctor?.email || this.#currentWeekOffset() <= 0) return;
    const targetOffset = this.#currentWeekOffset() - 1;
    this.#calendarFetch$.next({
      doctorEmail: doctor.email,
      doctorCedula: doctor.cedula,
      offset: targetOffset,
      autoExpand: false,
    });
  }

  /**
   * Restablece el calendario a la semana actual (Hoy)
   */
  goToToday(): void {
    const doctor = this.#activeProfessional();
    if (!doctor?.email) return;
    this.#calendarFetch$.next({
      doctorEmail: doctor.email,
      doctorCedula: doctor.cedula,
      offset: 0,
      autoExpand: false,
    });
  }

  /**
   * Refresca la semana actual del calendario para el profesional activo
   */
  refreshCalendar(): void {
    const doctor = this.#activeProfessional();
    if (!doctor?.email) return;
    this.#calendarFetch$.next({
      doctorEmail: doctor.email,
      doctorCedula: doctor.cedula,
      offset: this.#currentWeekOffset(),
      autoExpand: false,
    });
  }

  /**
   * Actualiza la pestaña activa en el flujo
   */
  setActiveTab(id: AgendadorTabId): void {
    this.#activeTab.set(id);
  }

  /**
   * Establece o limpia el horario preseleccionado proveniente del Dashboard
   */
  setPreselectedSlot(slot: IPreselectedSlot | null): void {
    this.#preselectedSlot.set(slot);
  }

  /**
   * Limpia únicamente el horario preseleccionado desde el Dashboard
   */
  clearPreselectedSlot(): void {
    this.#preselectedSlot.set(null);
  }

  /**
   * Resuelve el rango ISO UTC (startTime y endTime) para un horario preseleccionado
   * aplicando la duración real del procedimiento seleccionado.
   */
  resolvePreselectedSlotWindow(
    slot: IPreselectedSlot,
    durationMinutes: number
  ): { startTime: string; endTime: string } | null {
    const safeDuration =
      typeof durationMinutes === 'number' && durationMinutes >= 5 ? durationMinutes : 45;
    let startDate: Date | null = null;

    if (slot.startTime) {
      if (slot.startTime.includes('T')) {
        const parsed = new Date(slot.startTime);
        if (!Number.isNaN(parsed.getTime())) {
          startDate = parsed;
        }
      } else if (slot.date) {
        const match = slot.startTime.trim().match(/^(\d{1,2}):(\d{2})/);
        if (match) {
          const hh = match[1].padStart(2, '0');
          const mm = match[2];
          const parsed = new Date(`${slot.date}T${hh}:${mm}:00-05:00`);
          if (!Number.isNaN(parsed.getTime())) {
            startDate = parsed;
          }
        }
      }
    }

    if (!startDate) {
      return null;
    }

    const endDate = new Date(startDate.getTime() + safeDuration * 60 * 1000);
    return {
      startTime: startDate.toISOString(),
      endTime: endDate.toISOString(),
    };
  }

  /**
   * Confirma y crea directamente la cita médica usando el horario preseleccionado desde el Dashboard
   */
  bookPreselectedSlot(
    ctx: IBookingContext,
    slot: IPreselectedSlot,
    notes?: string
  ): Observable<IApiResponse<unknown>> {
    const window = this.resolvePreselectedSlotWindow(slot, ctx.procedure.duracionStandar || 45);
    if (!window) {
      return throwError(
        () =>
          new Error(
            `El horario preseleccionado (${slot.label}) no contiene una fecha y hora válidas.`
          )
      );
    }

    const patientFullName = `${ctx.patient.nombre} ${ctx.patient.apellidos}`.trim();
    const knownDoctor = this.#availableProfessionals().find((p) => p.cedula === ctx.doctor.cedula);
    const resolvedDoctor = knownDoctor ?? ctx.doctor;

    const body: ICreateAppointmentBody = {
      doctorEmail: resolvedDoctor.email,
      doctorCedula: resolvedDoctor.cedula,
      patientNationalId: ctx.patient.cedula,
      patientFullName,
      patientEmail: ctx.patient.correo,
      patientPhone: ctx.patient.celular,
      procedureId: ctx.procedure.idProcedimiento,
      procedureName: ctx.procedure.nombreProcedimiento,
      startTime: window.startTime,
      endTime: window.endTime,
      ...(notes ? { notes } : {}),
    };

    return this.confirmBooking(body).pipe(
      tap(() => {
        this.clearPreselectedSlot();
        this.clearBookingContext();
        this.refreshCalendar();
        this.#bookingSuccess$.next();
      })
    );
  }

  /**
   * Inicia el flujo de agendamiento guiado desde el Stepper hacia el Calendario:
   * 1. Almacena el contexto completo del paciente y procedimiento.
   * 2. Resuelve y selecciona al doctor contra el catálogo activo.
   * 3. Navega reactivamente a la pestaña del Calendario.
   */
  startBookingFlow(ctx: IBookingContext): void {
    this.#bookingContext.set(ctx);
    const knownDoctor = this.#availableProfessionals().find((p) => p.cedula === ctx.doctor.cedula);
    this.selectProfessional(knownDoctor ?? ctx.doctor);
    this.setActiveTab(AGENDADOR_TABS.CALENDAR);
  }

  /**
   * Resuelve la oferta de cita de control (PROC-EST-010) para un paciente con historia válida.
   * - Retorna null si no hay historia válida (sin cédula de médico tratante) o si el
   *   procedimiento de control no existe / está inactivo en el catálogo.
   * - `doctor` es null si el último médico tratante no está activo en el catálogo o no está
   *   asignado al procedimiento de control (en ese caso solo se preselecciona el procedimiento).
   */
  resolveControlBooking(
    history: IPatientHistory | null
  ): { procedure: IProcedure; doctor: IProfessionalSummary | null } | null {
    const doctorCedula = history?.ultimoMedicoTratanteCedula?.trim();
    if (!doctorCedula) return null;

    const procedure = this._procedures().find(
      (p) => p.idProcedimiento === CONTROL_PROCEDURE_ID && p.isActive !== false
    );
    if (!procedure) return null;

    const doctor = this.#availableProfessionals().find((p) => p.cedula === doctorCedula);
    const isAssigned = procedure.medicosRelacionados?.includes(doctorCedula) ?? false;

    return { procedure, doctor: doctor && isAssigned ? doctor : null };
  }

  /**
   * Limpia el contexto temporal de agendamiento y el historial del paciente verificado
   */
  clearBookingContext(): void {
    const hadContext = this.#bookingContext() !== null;
    this.#bookingContext.set(null);
    this._patientHistory.set(null);
    this.#isNewPatient.set(false);
    if (hadContext && this.#activeProfessional()?.email) {
      this.refreshCalendar();
    }
  }

  /**
   * Consulta el catálogo de especialistas activos desde el API Gateway (GET /api/doctors)
   * y establece el primer especialista como seleccionado por defecto si aún no hay ninguno activo.
   */
  fetchActiveProfessionals(): void {
    this.apiClient
      .get<IProfessionalSummary[]>('/api/doctors')
      .pipe(
        map((response) => response.data ?? []),
        catchError((error) => {
          console.error('Error al cargar profesionales activos desde API Gateway:', error);
          return of([]);
        })
      )
      .subscribe((doctors) => {
        this.#availableProfessionals.set(doctors);
        if (doctors.length > 0 && !this.#activeProfessional()) {
          this.selectProfessional(doctors[0]);
        }
      });
  }

  /**
   * Consulta el catálogo de códigos de área telefónicos desde el API Gateway (GET /api/area-codes)
   */
  fetchAreaCodes(): void {
    this.apiClient
      .get<IAreaCode[]>('/api/area-codes')
      .pipe(
        map((res) => {
          const items = res.data ?? [];
          return items.map((item) => ({
            ...item,
            patternString: item.patternString ?? item.pattern ?? '',
          }));
        }),
        catchError((error) => {
          console.error('Error al cargar códigos de área desde API Gateway:', error);
          return of([]);
        })
      )
      .subscribe({
        next: (data) => {
          this.#areaCodes.set(data);
        },
      });
  }

  /**
   * Selecciona el profesional médico activo en el calendario y busca disponibilidad profunda (autoExpand)
   */
  selectProfessional(professional: IProfessionalSummary): void {
    this.#activeProfessional.set(professional);
    if (professional.email) {
      this.#calendarFetch$.next({
        doctorEmail: professional.email,
        doctorCedula: professional.cedula,
        offset: 0,
        autoExpand: true,
      });
    }
  }

  /**
   * Selecciona el profesional médico activo a partir de su número de cédula y busca disponibilidad profunda
   */
  selectProfessionalByCedula(cedula: string): void {
    const doctor = this.#availableProfessionals().find((p) => p.cedula === cedula);
    if (doctor) {
      this.selectProfessional(doctor);
    }
  }

  /**
   * Fusiona slots 'reservado' genéricos consecutivos en un único bloque con rango de tiempo combinado.
   * Las citas agendadas por el bot (isAppEvent) se conservan como tarjetas individuales.
   */
  #mergeConsecutiveBusySlots(slots: TimeSlot[]): TimeSlot[] {
    const merged: TimeSlot[] = [];
    let i = 0;

    while (i < slots.length) {
      if (slots[i].status !== 'reservado' || slots[i].isAppEvent) {
        merged.push(slots[i]);
        i++;
        continue;
      }

      // Encontrar el fin del bloque consecutivo de reservados genéricos
      let j = i;
      while (j < slots.length && slots[j].status === 'reservado' && !slots[j].isAppEvent) {
        j++;
      }

      // Extraer hora de inicio del primer slot y hora de fin del último
      const rangeStart = slots[i].time.split(' - ')[0].trim();   // "13:00"
      const rangeEnd   = slots[j - 1].time.split(' - ')[1].trim(); // "15:15"
      let totalDuration = 0;
      for (let k = i; k < j; k++) {
        totalDuration += slots[k].durationMinutes ?? 45;
      }

      merged.push({
        id: slots[i].id,
        time: `${rangeStart} - ${rangeEnd}`,
        status: 'reservado',
        title: slots[i].title,
        startTime: slots[i].startTime,
        endTime: slots[j - 1].endTime,
        durationMinutes: totalDuration,
        mergedCount: j - i,
        isAppEvent: false,
      });

      i = j;
    }

    return merged;
  }

  /**
   * Mapea directamente la respuesta enriquecida de ISlotDisplay[] a la estructura de CalendarDay[],
   * transfiriendo timestamps, títulos y calculando el estado reactivo.
   */
  #mapToCalendarDays(
    days: Date[],
    backendDays: IDayAvailability[],
    doctorEmail: string
  ): CalendarDay[] {
    const today = getColombiaToday();
    const todayTime = today.getTime();
    const dayNames = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
    const monthShort = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

    return days.map((dayDate) => {
      const dateStr = formatDateYMD(dayDate);
      const dayTime = normalizeDate(dayDate).getTime();
      const isToday = dayTime === todayTime;
      const isPast = dayTime < todayTime;
      const dayOfWeek = dayDate.getDay();
      const isSunday = dayOfWeek === 0;
      const label = dayNames[dayOfWeek];
      const subLabel = `${dayDate.getDate()} ${monthShort[dayDate.getMonth()]}`;

      // Domingo o día pasado: columna no disponible sin slots
      if (isSunday || isPast) {
        return { date: dayDate, label, subLabel, slots: [], isToday, isPast, isAvailable: false };
      }

      const backendDay = backendDays.find((b) => b.date === dateStr);

      // Calendario no sincronizado: mostrar placeholder especial por columna
      if (backendDay && backendDay.isCalendarSynced === false) {
        return {
          date: dayDate,
          label,
          subLabel,
          slots: [],
          isToday,
          isPast,
          isAvailable: false,
          isCalendarSynced: false,
          doctorEmail,
        };
      }

      // Mapeo 1 a 1 directo de ISlotDisplay a TimeSlot
      const rawSlots: TimeSlot[] = (backendDay?.slots ?? []).map((slot: ISlotDisplay, index) => {
        const isAvailable = slot.isBookable === true;
        const isAppEvent = slot.status === 'TENTATIVE' || slot.status === 'CONFIRMED';
        let durationMinutes = slot.durationMinutes;
        if (!durationMinutes && slot.startTime && slot.endTime) {
          const diffMs = new Date(slot.endTime).getTime() - new Date(slot.startTime).getTime();
          if (diffMs > 0) {
            durationMinutes = Math.round(diffMs / 60000);
          }
        }
        return {
          id: `${dateStr}-slot-${index}`,
          time: slot.display,
          status: isAvailable ? ('disponible' as SlotStatus) : ('reservado' as SlotStatus),
          startTime: slot.startTime,
          endTime: slot.endTime,
          durationMinutes: durationMinutes ?? (this.#bookingContext()?.procedure?.duracionStandar || 45),
          title: slot.title,
          colorId: slot.colorId,
          googleEventId: slot.googleEventId,
          isAppEvent,
          patient: slot.patient,
          appEventStatus: slot.status,
        };
      });

      // Fusionar franjas ocupadas consecutivas en un único bloque
      const slots = this.#mergeConsecutiveBusySlots(rawSlots);

      return {
        date: dayDate,
        label,
        subLabel,
        slots,
        isToday,
        isPast,
        isAvailable: backendDay?.isWorkingDay ?? (slots.length > 0),
        isCalendarSynced: true,
      };
    });
  }

  /**
   * Consulta una única semana al backend y retorna calendarDays, offset y hasAvailable
   */
  #fetchWeekData(
    doctorEmail: string,
    offset: number,
    doctorCedula?: string
  ): Observable<{ calendarDays: CalendarDay[]; offset: number; hasAvailable: boolean }> {
    const { days, window } = getWeekSchedule(offset);
    const cedulaParam = doctorCedula ? `&doctorCedula=${encodeURIComponent(doctorCedula)}` : '';
    const procedureDuration = this.#bookingContext()?.procedure?.duracionStandar;
    const durationParam =
      typeof procedureDuration === 'number' && procedureDuration >= 5
        ? `&durationMinutes=${procedureDuration}`
        : '';

    const url = `/api/appointments/available-dates?doctorEmail=${encodeURIComponent(
      doctorEmail
    )}${cedulaParam}&startDate=${window.startDate}&endDate=${window.endDate}${durationParam}`;

    return this.apiClient.get<IDayAvailability[]>(url).pipe(
      map((response) => response.data ?? []),
      catchError((error) => {
        console.warn(`Error al consultar disponibilidad semanal para ${doctorEmail}:`, error);
        return of<IDayAvailability[]>([]);
      }),
      map((backendDays) => {
        const calendarDays = this.#mapToCalendarDays(days, backendDays, doctorEmail);
        const hasAvailable = calendarDays.some((d) => d.slots.some((s) => s.status === 'disponible'));
        console.log(
          `[Calendario] Offset ${offset}: ${backendDays.length} días recibidos del backend. ¿Tiene turnos libres?: ${hasAvailable}`
        );
        return { calendarDays, offset, hasAvailable };
      })
    );
  }

  /**
   * Búsqueda recursiva con RxJS switchMap de la primera semana disponible (offsets 0 a 3)
   */
  #searchAvailableWeek(
    doctorEmail: string,
    currentOffset = 0,
    doctorCedula?: string
  ): Observable<{ calendarDays: CalendarDay[]; offset: number; hasAvailable: boolean }> {
    return this.#fetchWeekData(doctorEmail, currentOffset, doctorCedula).pipe(
      switchMap((res) => {
        if (res.hasAvailable) {
          console.log(`[Calendario] Turnos disponibles encontrados en offset ${currentOffset}. Deteniendo búsqueda.`);
          return of(res);
        }
        if (currentOffset >= 3) {
          console.warn(`[Calendario] Límite de 4 semanas alcanzado sin disponibilidad.`);
          return of(res);
        }
        console.log(`[Calendario] Sin turnos en offset ${currentOffset}. Avanzando a offset ${currentOffset + 1}...`);
        return this.#searchAvailableWeek(doctorEmail, currentOffset + 1, doctorCedula);
      })
    );
  }

  /**
   * Carga la lista completa de procedimientos médicos desde el API Gateway
   */
  loadProcedures(): void {
    this.apiClient
      .get<IProcedure[]>('/api/procedures')
      .pipe(
        map((response) => response.data ?? []),
        catchError((error) => {
          console.error('Error al cargar procedimientos médicos desde Atlas:', error);
          return of([]);
        })
      )
      .subscribe((procedures) => {
        this._procedures.set(procedures);
      });
  }

  /**
   * Dispara la verificación de identidad del paciente contra el API Gateway
   * y actualiza el Signal de forma reactiva y síncrona para la vista.
   */
  verifyPatient(cedula: string): void {
    const cleanCedula = cedula?.trim();
    if (!cleanCedula) {
      this._patientHistory.set(null);
      this.#isNewPatient.set(false);
      return;
    }

    if (this._patientHistory()?.cedula !== cleanCedula) {
      this._patientHistory.set(null);
    }

    this.apiClient
      .get<IPatientHistory>(`/api/patients/${cleanCedula}`)
      .pipe(
        map((response) => response.data),
        tap((patient) => {
          if (patient) {
            this.#isNewPatient.set(false);
          } else {
            this.#isNewPatient.set(true);
          }
        }),
        catchError((error) => {
          console.warn(`Paciente con cédula ${cleanCedula} no encontrado o error en gateway:`, error);
          this._patientHistory.set(null);
          this.#isNewPatient.set(true);
          return of(null);
        })
      )
      .subscribe((patient) => {
        this._patientHistory.set(patient);
      });
  }

  /**
   * Registra un nuevo paciente en la BD (POST /api/patients) antes de avanzar al paso 3
   */
  createPatient(patientData: ICreatePatientRequest): Observable<IApiResponse<IPatientHistory>> {
    return this.apiClient.post<IPatientHistory>('/api/patients', patientData).pipe(
      tap((response) => {
        const savedPatient: IPatientHistory =
          response.data ?? (response as unknown as IPatientHistory);
        this.#isNewPatient.set(false);
        this._patientHistory.set(savedPatient);
      })
    );
  }

  /**
   * Consulta los médicos profesionales asignados a un procedimiento determinado
   */
  getProcedureDoctors(procedureId: string): Observable<IProfessionalSummary[]> {
    return this.apiClient
      .get<IProfessionalSummary[]>(`/api/procedures/${procedureId}/doctors`)
      .pipe(
        map((response) => response.data ?? []),
        catchError((error) => {
          console.error(`Error al consultar médicos para el procedimiento ${procedureId}:`, error);
          return of([]);
        })
      );
  }

  /**
   * Consulta las fechas y turnos disponibles para un procedimiento médico determinado
   */
  getAvailableDates(procedureId: string): Observable<IDayAvailability[]> {
    return this.apiClient
      .get<IDayAvailability[]>(`/api/appointments/available-dates?procedureId=${procedureId}`)
      .pipe(map((response) => response.data ?? []));
  }

  /**
   * Orquesta la creación y confirmación de la cita médica a partir del turno seleccionado
   * y el contexto activo, limpiando el estado y actualizando la navegación al finalizar.
   */
  bookSlot(slot: TimeSlot, notes?: string): Observable<IApiResponse<unknown>> {
    const ctx = this.#bookingContext();
    if (!ctx) {
      return throwError(
        () => new Error('No se puede agendar cita sin un contexto de paciente y procedimiento.')
      );
    }
    const doctor = this.#activeProfessional();
    if (!doctor) {
      return throwError(
        () => new Error('No se puede agendar cita sin un profesional médico seleccionado.')
      );
    }
    if (!slot.startTime || !slot.endTime) {
      return throwError(
        () => new Error(`El turno seleccionado (${slot.time}) carece de timestamps ISO (startTime / endTime).`)
      );
    }

    const patientFullName = `${ctx.patient.nombre} ${ctx.patient.apellidos}`.trim();

    const body: ICreateAppointmentBody = {
      doctorEmail: doctor.email,
      doctorCedula: doctor.cedula,
      patientNationalId: ctx.patient.cedula,
      patientFullName,
      patientEmail: ctx.patient.correo,
      patientPhone: ctx.patient.celular,
      procedureId: ctx.procedure.idProcedimiento,
      procedureName: ctx.procedure.nombreProcedimiento,
      startTime: slot.startTime,
      endTime: slot.endTime,
      ...(notes ? { notes } : {}),
    };

    return this.confirmBooking(body).pipe(
      tap(() => {
        this.clearBookingContext();
        this.refreshCalendar();
        this.#bookingSuccess$.next();
      })
    );
  }

  /**
   * Orquesta la mutación para crear y confirmar la cita médica contra el API Gateway (POST /api/appointments)
   */
  confirmBooking(body: ICreateAppointmentBody): Observable<IApiResponse<unknown>> {
    return this.apiClient.post<unknown>('/api/appointments', body);
  }

  /**
   * Restablece todas las señales con datos clínicos, de agenda y de usuario ante el cierre de sesión.
   */
  public resetState(): void {
    this.#bookingContext.set(null);
    this.#preselectedSlot.set(null);
    this._patientHistory.set(null);
    this.#isNewPatient.set(false);
    this._procedures.set([]);
    this.#weekDays.set([]);
    this.#activeProfessional.set(null);
    this.#availableProfessionals.set([]);
    this.#currentWeekOffset.set(0);
    this.#calendarError.set(null);
    this.#activeTab.set(AGENDADOR_TABS.FORM);
  }
}
