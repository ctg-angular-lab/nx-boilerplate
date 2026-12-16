import {
  Component,
  ChangeDetectionStrategy,
  DestroyRef,
  inject,
  signal,
  computed,
  effect,
  viewChild,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import {
  FormBuilder,
  FormGroup,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { MatStepper, MatStepperModule } from '@angular/material/stepper';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatDialog } from '@angular/material/dialog';
import { filter, switchMap } from 'rxjs';
import {
  StepCedulaComponent,
  StepPersonalInfoComponent,
  StepProcedureSelectionComponent,
  AgendarModalComponent,
  AgendarModalData,
  AgendarModalResult,
  ConfirmationModalComponent,
  ConfirmationModalData,
  AvailableDate,
} from '@nx-boilerplate/layouts';
import {
  IBookingPatient,
  ICreatePatientRequest,
  IProcedure,
  IProfessionalSummary,
} from '@nx-boilerplate/api-interfaces';
import {
  REGEX_ONLY_NUMBERS,
  REGEX_LETTERS_ACCENTS_SPACES,
  REGEX_EMAIL,
} from '@nx-boilerplate/utils';
import { AppointmentLogicService } from '../../services/appointment-logic.service';
import { ConfirmacionCitasService } from '../../services/confirmacion-citas.service';
import { IPreselectedSlot } from '../../models/booking.models';

@Component({
  selector: 'app-agendar-cita',
  standalone: true,
  imports: [
    CommonModule,
    ReactiveFormsModule,
    MatStepperModule,
    MatButtonModule,
    MatIconModule,
    StepCedulaComponent,
    StepPersonalInfoComponent,
    StepProcedureSelectionComponent,
  ],
  templateUrl: './agendar-cita.component.html',
  styleUrl: './agendar-cita.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AgendarCitaComponent {
  private readonly fb = inject(FormBuilder);
  private readonly dialog = inject(MatDialog);
  public readonly appointmentLogic = inject(AppointmentLogicService);
  private readonly confirmacionService = inject(ConfirmacionCitasService);
  private readonly destroyRef = inject(DestroyRef);
  readonly title = signal<string>('Formulario de Agendamiento');
  readonly stepper = viewChild.required(MatStepper);
  readonly isSubmittingPatient = signal<boolean>(false);
  readonly form = this.fb.group({
    step1: this.fb.group({
      cedula: [
        '',
        [
          Validators.required,
          Validators.pattern(REGEX_ONLY_NUMBERS),
          Validators.minLength(7),
        ],
      ],
    }),
    step2: this.fb.group({
      nombre: [
        '',
        [
          Validators.required,
          Validators.pattern(REGEX_LETTERS_ACCENTS_SPACES),
          Validators.minLength(3),
          Validators.maxLength(15),
        ],
      ],
      apellidos: [
        '',
        [
          Validators.required,
          Validators.pattern(REGEX_LETTERS_ACCENTS_SPACES),
          Validators.minLength(3),
          Validators.maxLength(15),
        ],
      ],
      correo: [
        '',
        [Validators.required, Validators.email, Validators.pattern(REGEX_EMAIL)],
      ],
      indicativo: ['+57', [Validators.required]],
      numeroCelular: ['', [Validators.required, Validators.pattern(/^3\d{9}$/)]],
    }),
    step3: this.fb.group({
      procedimientoId: ['', [Validators.required]],
    }),
  });
  get step1Group(): FormGroup {
    return this.form.controls.step1;
  }
  get step2Group(): FormGroup {
    return this.form.controls.step2;
  }
  get step3Group(): FormGroup {
    return this.form.controls.step3;
  }
  readonly patientHistory = this.appointmentLogic.patientHistory;
  readonly procedures = this.appointmentLogic.procedures;
  readonly availableDates = signal<AvailableDate[]>([]);
  readonly procedureDoctors = signal<IProfessionalSummary[]>([]);
  readonly doctorsLoaded = signal<boolean>(false);
  readonly patientInfo = computed(() => {
    const rawStep2 = this.step2Group.getRawValue();
    return {
      nombre: rawStep2.nombre || this.patientHistory()?.nombre || '',
      apellidos: rawStep2.apellidos || this.patientHistory()?.apellidos || '',
    };
  });

  readonly preselectedDoctorName = computed<string | null>(() => {
    const slot = this.appointmentLogic.preselectedSlot();
    if (!slot) return null;
    if (slot.doctorName?.trim()) return slot.doctorName.trim();
    if (slot.doctorCedula) {
      const found = this.appointmentLogic
        .availableProfessionals()
        .find((d) => d.cedula === slot.doctorCedula);
      if (found) {
        return `Dr(a). ${found.nombres} ${found.apellidos}`.trim();
      }
    }
    return null;
  });

  constructor() {
    this.appointmentLogic.fetchAreaCodes();

    effect(() => {
      const patient = this.patientHistory();
      if (patient) {
        let indicativo = '+57';
        let numeroCelular = patient.celular?.trim() ?? '';

        const areaCodes = this.appointmentLogic.areaCodes();
        const matched = areaCodes.find((a) => numeroCelular.startsWith(a.code));
        if (matched) {
          indicativo = matched.code;
          numeroCelular = numeroCelular.slice(matched.code.length);
        } else if (numeroCelular.startsWith('+')) {
          const match = numeroCelular.match(/^(\+\d{1,4})(.*)$/);
          if (match) {
            indicativo = match[1];
            numeroCelular = match[2];
          }
        }

        this.step2Group.patchValue({
          nombre: patient.nombre ?? '',
          apellidos: patient.apellidos ?? '',
          correo: patient.correo ?? '',
          indicativo,
          numeroCelular,
        });
      } else {
        this.step2Group.reset({
          nombre: '',
          apellidos: '',
          correo: '',
          indicativo: '+57',
          numeroCelular: '',
        });
        this.step2Group.markAsPristine();
        this.step2Group.markAsUntouched();
        const step2 = this.stepper()?.steps?.get(1);
        if (step2) {
          step2.interacted = false;
        }
      }
    });

    const indicativoSub = this.form.controls.step2.controls.indicativo.valueChanges
      .subscribe((code) => {
        const areaCodes = this.appointmentLogic.areaCodes();
        const selected = areaCodes.find((a) => a.code === code);
        const pattern = selected?.patternString ?? selected?.pattern;

        if (pattern) {
          try {
            const regex = new RegExp(pattern);
            this.form.controls.step2.controls.numeroCelular.setValidators([
              Validators.required,
              Validators.pattern(regex),
            ]);
          } catch (e) {
            console.error('Error al compilar regex de código de área:', e);
            this.form.controls.step2.controls.numeroCelular.setValidators([Validators.required]);
          }
        } else {
          this.form.controls.step2.controls.numeroCelular.setValidators([Validators.required]);
        }
        this.form.controls.step2.controls.numeroCelular.updateValueAndValidity();
      });

    const sub = this.form.controls.step3.controls.procedimientoId.valueChanges
      .pipe(
        filter((id): id is string => typeof id === 'string' && id.trim().length > 0),
        switchMap((id) => {
          this.doctorsLoaded.set(false);
          return this.appointmentLogic.getProcedureDoctors(id);
        })
      )
      .subscribe((doctors) => {
        this.procedureDoctors.set(doctors);
        this.doctorsLoaded.set(true);
        console.log('Doctores asignados al procedimiento:', doctors);
      });

    const successSub = this.appointmentLogic.bookingSuccess$.subscribe(() => {
      this.form.reset({
        step2: {
          indicativo: '+57',
        },
      });
      this.procedureDoctors.set([]);
      this.doctorsLoaded.set(false);
      this.stepper()?.reset();
    });

    this.destroyRef.onDestroy(() => {
      indicativoSub.unsubscribe();
      sub.unsubscribe();
      successSub.unsubscribe();
    });
  }

  onStep1Submit(): void {
    if (this.form.controls.step1.invalid) {
      this.form.controls.step1.markAllAsTouched();
      return;
    }
    this.verifyCedula();
    this.stepper().next();
  }

  verifyCedula(): void {
    const cedula = this.step1Group.controls['cedula'].value;
    if (cedula) {
      this.step2Group.reset({
        nombre: '',
        apellidos: '',
        correo: '',
        indicativo: '+57',
        numeroCelular: '',
      });
      this.step2Group.markAsPristine();
      this.step2Group.markAsUntouched();
      const step2 = this.stepper()?.steps?.get(1);
      if (step2) {
        step2.interacted = false;
      }
      this.appointmentLogic.verifyPatient(cedula);
    }
  }


  onStep2Submit(): void {
    if (this.form.controls.step2.invalid) {
      this.form.controls.step2.markAllAsTouched();
      return;
    }

    if (!this.appointmentLogic.isNewPatient()) {
      this.offerControlAppointmentOrContinue();
      return;
    }

    const cedula = this.step1Group.controls['cedula'].value?.trim() || '';
    const step2Values = this.step2Group.getRawValue();
    const celularCompleto = `${step2Values.indicativo?.trim() || ''}${step2Values.numeroCelular?.trim() || ''}`.trim();

    const patientData: ICreatePatientRequest = {
      cedula,
      nombre: step2Values.nombre?.trim() || '',
      apellidos: step2Values.apellidos?.trim() || '',
      correo: step2Values.correo?.trim() || '',
      celular: celularCompleto,
    };

    this.isSubmittingPatient.set(true);
    this.appointmentLogic.createPatient(patientData).subscribe({
      next: () => {
        this.isSubmittingPatient.set(false);
        this.stepper().next();
      },
      error: (error) => {
        this.isSubmittingPatient.set(false);
        console.error('Error al registrar nuevo paciente:', error);
      },
    });
  }

  /**
   * Paciente existente con historia médica válida: ofrece una cita de control (PROC-EST-010)
   * con su último médico tratante. Siempre pregunta (no se recuerda la decisión previa).
   * - Confirmar: salta al calendario con el médico tratante y el procedimiento de control.
   * - Cancelar: continúa al paso 3.
   * - Médico no disponible para el procedimiento: paso 3 con el procedimiento preseleccionado.
   */
  private offerControlAppointmentOrContinue(): void {
    const control = this.appointmentLogic.resolveControlBooking(this.patientHistory());

    if (!control) {
      this.stepper().next();
      return;
    }

    const { procedure, doctor } = control;

    if (!doctor) {
      this.step3Group.patchValue({ procedimientoId: procedure.idProcedimiento });
      this.stepper().next();
      return;
    }

    const doctorName = `${doctor.nombres} ${doctor.apellidos}`.trim();
    const modalData: ConfirmationModalData<boolean> = {
      title: 'Cita de control',
      text: `¿Deseas agendar cita de control con el profesional "${doctorName}"?`,
      actions: [
        { label: 'Cancelar', color: 'default', value: false },
        { label: 'Confirmar', color: 'primary', value: true },
      ],
    };

    const dialogRef = this.dialog.open<
      ConfirmationModalComponent,
      ConfirmationModalData<boolean>,
      boolean
    >(ConfirmationModalComponent, {
      data: modalData,
      width: '450px',
      disableClose: true,
    });

    dialogRef.afterClosed().subscribe((confirmed) => {
      if (confirmed) {
        const preselected = this.appointmentLogic.preselectedSlot();
        const matchesDoctor =
          preselected &&
          (!preselected.doctorCedula || preselected.doctorCedula === doctor.cedula);

        if (preselected && matchesDoctor) {
          this.openDirectBookingModal(procedure, doctor, preselected);
          return;
        }

        this.appointmentLogic.startBookingFlow({
          patient: this.buildBookingPatient(),
          procedure,
          doctor,
        });
      } else {
        this.stepper().next();
      }
    });
  }

  private buildBookingPatient(): IBookingPatient {
    const step1 = this.step1Group.getRawValue();
    const step2 = this.step2Group.getRawValue();
    return {
      cedula: step1.cedula?.trim() || '',
      nombre: step2.nombre?.trim() || '',
      apellidos: step2.apellidos?.trim() || '',
      correo: step2.correo?.trim() || '',
      celular: `${step2.indicativo?.trim() || ''}${step2.numeroCelular?.trim() || ''}`.trim(),
    };
  }

  onWaitlistRequested(): void {
    const nombre = this.step2Group.get('nombre')?.value || '';
    const apellido = this.step2Group.get('apellidos')?.value || '';

    const modalData: ConfirmationModalData<boolean> = {
      title: 'Lista de Espera',
      text: `Sr(a) ${nombre} ${apellido}, ¿desea registrarse en la lista de espera? Le notificaremos automáticamente cuando se libere un turno.`,
      actions: [
        { label: 'Unirme a la lista', color: 'primary', value: true },
        { label: 'Cancelar', color: 'default', value: false },
      ],
    };

    const dialogRef = this.dialog.open<
      ConfirmationModalComponent,
      ConfirmationModalData<boolean>,
      boolean
    >(ConfirmationModalComponent, {
      data: modalData,
      width: '450px',
      disableClose: true,
    });

    dialogRef.afterClosed().subscribe((result) => {
      if (result) {
        console.log('Paciente registrado en lista de espera');
      }
    });
  }

  onClearPreselectedSlot(): void {
    this.appointmentLogic.clearPreselectedSlot();
  }

  onConfirmDirectAppointment(): void {
    const slot = this.appointmentLogic.preselectedSlot();
    if (!slot) return;

    const step3 = this.step3Group.getRawValue();
    const procId = step3.procedimientoId;

    const procedure = this.procedures().find(
      (p) => p.idProcedimiento === procId || (p as unknown as { id?: string }).id === procId
    );
    if (!procedure) return;

    const doctor = this.resolvePreselectedDoctor(slot);
    if (!doctor) return;

    this.openDirectBookingModal(procedure, doctor, slot);
  }

  private resolvePreselectedDoctor(slot: IPreselectedSlot): IProfessionalSummary | null {
    const allDocs = this.appointmentLogic.availableProfessionals();
    if (slot.doctorCedula) {
      const byCatalog = allDocs.find((d) => d.cedula === slot.doctorCedula);
      if (byCatalog) return byCatalog;

      const byProc = this.procedureDoctors().find((d) => d.cedula === slot.doctorCedula);
      if (byProc) return byProc;

      if (slot.doctorEmail) {
        const cleanName = (slot.doctorName || '').replace(/^Dr\(a\)\.\s*/i, '').trim();
        const parts = cleanName.split(/\s+/).filter(Boolean);
        return {
          cedula: slot.doctorCedula,
          nombres: parts[0] || cleanName || 'Profesional',
          apellidos: parts.slice(1).join(' '),
          email: slot.doctorEmail,
          profesion: '',
          horarioTrabajo: {
            diasLaborales: [],
            horaInicio: '08:00',
            horaFin: '18:00',
          },
        };
      }
    }

    return this.appointmentLogic.activeProfessional() ?? allDocs[0] ?? null;
  }

  onConfirmPreselectedSlot(doctor: IProfessionalSummary): void {
    const slot = this.appointmentLogic.preselectedSlot();
    if (!slot) {
      this.onViewCalendar(doctor);
      return;
    }

    const step3 = this.step3Group.getRawValue();
    const procId = step3.procedimientoId;

    const procedure = this.procedures().find(
      (p) => p.idProcedimiento === procId || (p as unknown as { id?: string }).id === procId
    );
    if (!procedure) return;

    this.openDirectBookingModal(procedure, doctor, slot);
  }

  private openDirectBookingModal(
    procedure: IProcedure,
    doctor: IProfessionalSummary,
    slot: IPreselectedSlot
  ): void {
    const patient = this.buildBookingPatient();
    const window = this.appointmentLogic.resolvePreselectedSlotWindow(
      slot,
      procedure.duracionStandar || 45
    );

    if (!window) {
      this.appointmentLogic.startBookingFlow({ patient, procedure, doctor });
      return;
    }

    const professionalName = `${doctor.nombres} ${doctor.apellidos}`.trim();

    const dialogRef = this.dialog.open<
      AgendarModalComponent,
      AgendarModalData,
      AgendarModalResult
    >(AgendarModalComponent, {
      data: {
        title: procedure.nombreProcedimiento,
        professional: professionalName,
        dateRange: slot.label,
        patient,
        startTime: window.startTime,
        endTime: window.endTime,
        slotStatus: 'AVAILABLE',
      },
    });

    dialogRef.afterClosed().subscribe((result) => {
      if (!result?.agendar) return;

      const ctx = { patient, procedure, doctor };
      this.appointmentLogic.bookPreselectedSlot(ctx, slot, result.notes).subscribe({
        next: () => {
          this.confirmacionService.setSelectedDate(slot.date);
          this.openSuccessModal();
        },
        error: (err: unknown) => {
          console.error('Error agendando la cita en horario preseleccionado:', err);
          const backendMessage = (err as { error?: { message?: string } })?.error?.message;
          this.openSlotUnavailableModal(ctx, backendMessage);
        },
      });
    });
  }

  private openSuccessModal(): void {
    const modalData: ConfirmationModalData<boolean> = {
      title: '¡Cita Confirmada con Éxito!',
      text: 'Tu cita médica ha sido agendada correctamente. Hemos enviado los detalles a tu correo electrónico registrado.',
      actions: [{ label: 'Aceptar', color: 'primary', value: true }],
    };

    this.dialog.open(ConfirmationModalComponent, {
      data: modalData,
      width: '450px',
      disableClose: true,
    });
  }

  private openSlotUnavailableModal(
    ctx: {
      patient: IBookingPatient;
      procedure: IProcedure;
      doctor: IProfessionalSummary;
    },
    backendMessage?: string
  ): void {
    const modalData: ConfirmationModalData<boolean> = {
      title: 'No se pudo confirmar la cita',
      text:
        backendMessage ||
        'No fue posible agendar en el horario preseleccionado (puede haber sido ocupado recientemente). ¿Deseas ver el calendario del profesional para elegir otro espacio?',
      actions: [
        { label: 'Cancelar', color: 'default', value: false },
        { label: 'Ver calendario', color: 'primary', value: true },
      ],
    };

    this.dialog
      .open<ConfirmationModalComponent, ConfirmationModalData<boolean>, boolean>(
        ConfirmationModalComponent,
        {
          data: modalData,
          width: '450px',
          disableClose: true,
        }
      )
      .afterClosed()
      .subscribe((openCalendar) => {
        if (openCalendar) {
          this.appointmentLogic.clearPreselectedSlot();
          this.appointmentLogic.startBookingFlow(ctx);
        }
      });
  }

  onViewCalendar(doctor: IProfessionalSummary): void {
    const step3 = this.step3Group.getRawValue();
    const procId = step3.procedimientoId;

    const procedure = this.procedures().find(
      (p) => p.idProcedimiento === procId || (p as unknown as { id?: string }).id === procId
    );
    if (!procedure) return;

    this.appointmentLogic.startBookingFlow({
      patient: this.buildBookingPatient(),
      procedure,
      doctor,
    });
  }
}

