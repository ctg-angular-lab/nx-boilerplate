import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import {
  FormBuilder,
  FormGroup,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatChipsModule } from '@angular/material/chips';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import {
  IAreaCode,
  IMedicalCategory,
  ISpecialtyCategoryRef,
  IWorkSchedule,
  UserRole,
} from '@nx-boilerplate/api-interfaces';
import { AuthOnboardingService } from '../../services/auth-onboarding.service';

@Component({
  selector: 'app-onboarding-form',
  standalone: true,
  imports: [
    CommonModule,
    ReactiveFormsModule,
    MatCardModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatButtonModule,
    MatIconModule,
    MatChipsModule,
    MatProgressSpinnerModule,
    MatSlideToggleModule,
  ],
  template: `
    <div class="onboarding-container">
      <mat-card class="onboarding-card" appearance="outlined">
        <!-- Header con avatar de Google y bienvenida -->
        <mat-card-header class="onboarding-header">
          <div class="user-avatar-wrapper">
            @if (prefill()?.avatarUrl && !avatarLoadError()) {
              <img
                [src]="prefill()?.avatarUrl"
                alt="Avatar de usuario"
                class="user-avatar"
                referrerpolicy="no-referrer"
                (error)="avatarLoadError.set(true)"
              />
            } @else {
              <div class="avatar-fallback">
                <mat-icon>person</mat-icon>
              </div>
            }
          </div>
          <mat-card-title class="onboarding-title">
            ¡Bienvenido(a), {{ prefill()?.nombres || 'Doctor(a)' }}!
          </mat-card-title>
          <mat-card-subtitle class="onboarding-subtitle">
            @if (isInvited()) {
              Has sido invitado a formar parte del consultorio
              <strong>{{ invitation()?.nombre_consultorio || 'Médico' }}</strong
              >. Completa tu perfil profesional para comenzar.
            } @else {
              Completa los datos para personalizar tu espacio de trabajo.
            }
          </mat-card-subtitle>
        </mat-card-header>

        <mat-card-content class="onboarding-content">
          @if (errorMessage()) {
            <div class="error-banner" role="alert">
              <mat-icon class="error-icon">error_outline</mat-icon>
              <span class="error-text">{{ errorMessage() }}</span>
            </div>
          }

          <form [formGroup]="form" (ngSubmit)="onSubmit()" class="form-grid">
            <!-- COLUMNA 1: Datos del Profesional -->
            <div class="form-column">
              <h3 class="section-title">
                <mat-icon class="section-icon">badge</mat-icon>
                1. Datos del Profesional
              </h3>

              <mat-form-field appearance="outline" class="w-full has-hint">
                <mat-label>Correo Electrónico (Google)</mat-label>
                <input matInput formControlName="email" readonly />
                <mat-icon matSuffix class="verified-icon">verified</mat-icon>
                <mat-hint>Verificado mediante Google OAuth</mat-hint>
              </mat-form-field>

              <div class="row-2">
                <mat-form-field appearance="outline" class="w-half">
                  <mat-label>Nombres</mat-label>
                  <input matInput formControlName="nombres" placeholder="Ej. Ana María" />
                  @if (form.get('nombres')?.hasError('required')) {
                    <mat-error>Los nombres son obligatorios</mat-error>
                  }
                </mat-form-field>

                <mat-form-field appearance="outline" class="w-half">
                  <mat-label>Apellidos</mat-label>
                  <input matInput formControlName="apellidos" placeholder="Ej. Gómez Botero" />
                  @if (form.get('apellidos')?.hasError('required')) {
                    <mat-error>Los apellidos son obligatorios</mat-error>
                  }
                </mat-form-field>
              </div>

              <div class="row-2">
                <mat-form-field appearance="outline" class="w-half">
                  <mat-label>Cédula de Ciudadanía</mat-label>
                  <input
                    matInput
                    formControlName="cedula"
                    placeholder="7 a 15 dígitos"
                    maxlength="15"
                  />
                  @if (form.get('cedula')?.hasError('required')) {
                    <mat-error>La cédula es requerida</mat-error>
                  }
                  @if (form.get('cedula')?.hasError('pattern')) {
                    <mat-error>Debe contener entre 7 y 15 números</mat-error>
                  }
                </mat-form-field>

                <mat-form-field appearance="outline" class="w-half">
                  <mat-label>Celular</mat-label>
                  <input
                    matInput
                    formControlName="celular"
                    placeholder="Ej. 3001234567"
                    maxlength="15"
                  />
                  @if (form.get('celular')?.hasError('required')) {
                    <mat-error>El celular es requerido</mat-error>
                  }
                </mat-form-field>
              </div>

              <mat-form-field appearance="outline" class="w-full">
                <mat-label>Especialidad / Categoría Médica</mat-label>
                <mat-select
                  formControlName="specialtyCategoryId"
                  (selectionChange)="onSpecialtyChange($event.value)"
                >
                  @for (cat of categories(); track cat.categoryId) {
                    <mat-option [value]="cat.categoryId">{{ cat.name }}</mat-option>
                  }
                </mat-select>
                @if (form.get('specialtyCategoryId')?.hasError('required')) {
                  <mat-error>Selecciona una especialidad</mat-error>
                }
              </mat-form-field>

              <mat-form-field appearance="outline" class="w-full">
                <mat-label>Profesión / Título</mat-label>
                <input
                  matInput
                  formControlName="profesion"
                  placeholder="Ej. Médico Especialista en Medicina Estética"
                />
                @if (form.get('profesion')?.hasError('required')) {
                  <mat-error>La profesión es obligatoria</mat-error>
                }
              </mat-form-field>

              <mat-form-field appearance="outline" class="w-full">
                <mat-label>Acto Administrativo / Registro Médico (Opcional)</mat-label>
                <input
                  matInput
                  formControlName="actoAdministrativo"
                  placeholder="Ej. Res. 12345 de MinSalud / Tarjeta Profesional"
                />
              </mat-form-field>
            </div>

            <!-- COLUMNA 2: Configuración del Consultorio y Horario -->
            <div class="form-column">
              <h3 class="section-title">
                <mat-icon class="section-icon">domain</mat-icon>
                2. Configuración de Consultorio
              </h3>

              @if (isInvited()) {
                <div class="invited-badge">
                  <mat-icon class="invited-icon">groups</mat-icon>
                  <div>
                    <span class="invited-label">Consultorio Anfitrión</span>
                    <h4 class="invited-name">{{ invitation()?.nombre_consultorio }}</h4>
                  </div>
                </div>

                <mat-form-field appearance="outline" class="w-full has-hint">
                  <mat-label>Rol Asignado en el Consultorio</mat-label>
                  <mat-select formControlName="rol">
                    <mat-option value="Medico_Afiliado">Médico Afiliado</mat-option>
                    <mat-option value="Recepcionista">Recepcionista</mat-option>
                  </mat-select>
                  <mat-hint>Determina los permisos dentro del consultorio anfitrión</mat-hint>
                </mat-form-field>
              } @else {
                <mat-form-field appearance="outline" class="w-full has-hint">
                  <mat-label>Nombre del Consultorio (Opcional)</mat-label>
                  <input
                    matInput
                    formControlName="nombre_consultorio"
                    placeholder="Ej. DermoSalud Especialistas"
                  />
                  <mat-hint>Si lo dejas en blanco, se asignará un código automático</mat-hint>
                </mat-form-field>

                <div class="affiliates-section">
                  <div class="affiliates-toggle-row">
                    <mat-slide-toggle
                      [checked]="enableAffiliates()"
                      (change)="onToggleAffiliates($event.checked)"
                      color="primary"
                    >
                      <span class="affiliates-label">Invitar Colaboradores / Médicos Afiliados</span>
                    </mat-slide-toggle>
                  </div>

                  @if (enableAffiliates()) {
                    <div class="affiliates-expanded">
                      <div class="affiliate-input-row">
                        <mat-form-field appearance="outline" class="flex-grow">
                          <mat-label>Correo electrónico del colaborador</mat-label>
                          <input
                            matInput
                            [value]="newAffiliateEmail()"
                            (input)="onAffiliateInput($event)"
                            (keydown.enter)="addAffiliate($event)"
                            placeholder="colega@clinica.com"
                          />
                        </mat-form-field>
                        <button
                          mat-stroked-button
                          type="button"
                          class="add-affiliate-btn"
                          aria-label="Agregar colaborador"
                          (click)="addAffiliate()"
                        >
                          <mat-icon>add</mat-icon>
                        </button>
                      </div>

                      @if (affiliates().length > 0) {
                        <mat-chip-set class="affiliates-chips">
                          @for (email of affiliates(); track email) {
                            <mat-chip-row (removed)="removeAffiliate(email)">
                              {{ email }}
                              <button matChipRemove aria-label="Remover colaborador">
                                <mat-icon>cancel</mat-icon>
                              </button>
                            </mat-chip-row>
                          }
                        </mat-chip-set>
                      } @else {
                        <span class="affiliates-hint">
                          Ingresa el correo y pulsa "+" para agregarlo a la lista de invitación.
                        </span>
                      }
                    </div>
                  }
                </div>
              }

              <!-- Sección de Horario de Trabajo Predeterminado -->
              <div class="schedule-summary-card">
                <div class="schedule-header">
                  <mat-icon class="schedule-icon">schedule</mat-icon>
                  <div>
                    <h4 class="schedule-title">Horario Laboral Inicial</h4>
                    <span class="schedule-subtitle">Lunes a Viernes, 08:00 a 17:00 (Receso: 12:00 a 13:00)</span>
                  </div>
                </div>
                <span class="schedule-note">
                  Podrás personalizar tus días laborales, descansos y excepciones más adelante en la agenda.
                </span>
              </div>
            </div>
          </form>

          <div class="form-actions">
            <button
              mat-flat-button
              color="primary"
              class="submit-btn"
              [disabled]="form.invalid || isSubmitting()"
              (click)="onSubmit()"
              type="button"
            >
              @if (isSubmitting()) {
                <mat-spinner diameter="20" class="btn-spinner"></mat-spinner>
                <span>Configurando tu consultorio...</span>
              } @else {
                <ng-container>
                  <mat-icon>check_circle</mat-icon>
                  <span>{{ isInvited() ? 'Completar Registro e Ingresar' : 'Crear Consultorio e Ingresar' }}</span>
                </ng-container>
              }
            </button>
          </div>
        </mat-card-content>
      </mat-card>
    </div>
  `,
  styles: [
    `
      .onboarding-container {
        display: flex;
        justify-content: center;
        align-items: center;
        min-height: calc(100vh - 120px);
        padding: 32px 16px;
        background-color: var(--sys-color-surface, #fafafa);
      }

      .onboarding-card {
        width: 100%;
        max-width: 960px;
        border-radius: 16px;
        padding: 24px 16px;
        background-color: var(--sys-color-surface-container-lowest, #ffffff);
        border: 1px solid var(--sys-color-outline-variant, #e0e0e0);
        box-shadow: 0 4px 16px rgba(0, 0, 0, 0.04);
      }

      .onboarding-header {
        display: flex;
        flex-direction: column;
        align-items: center;
        text-align: center;
        margin-bottom: 24px;
      }

      .user-avatar-wrapper {
        margin-bottom: 12px;
      }

      .user-avatar {
        width: 64px;
        height: 64px;
        border-radius: 50%;
        border: 2px solid var(--sys-color-primary, #1a73e8);
      }

      .avatar-fallback {
        display: flex;
        align-items: center;
        justify-content: center;
        width: 64px;
        height: 64px;
        border-radius: 50%;
        background-color: var(--sys-color-primary-container, #e8f0fe);
        color: var(--sys-color-primary, #1a73e8);
      }

      .onboarding-title {
        font-size: 24px;
        font-weight: 600;
        color: var(--sys-color-on-surface, #202124);
      }

      .onboarding-subtitle {
        font-size: 14px;
        color: var(--sys-color-on-surface-variant, #5f6368);
        max-width: 620px;
        margin-top: 6px;
        line-height: 1.4;
      }

      .error-banner {
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 12px 16px;
        border-radius: 8px;
        background-color: var(--sys-color-error-container, #fce8e6);
        color: var(--sys-color-on-error-container, #c5221f);
        margin-bottom: 24px;
        font-size: 14px;
      }

      .error-icon {
        font-size: 20px;
        width: 20px;
        height: 20px;
        flex-shrink: 0;
      }

      .form-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 32px;
      }

      @media (max-width: 768px) {
        .form-grid {
          grid-template-columns: 1fr;
          gap: 24px;
        }
      }

      .form-column {
        display: flex;
        flex-direction: column;
      }

      .section-title {
        display: flex;
        align-items: center;
        gap: 8px;
        font-size: 16px;
        font-weight: 600;
        color: var(--sys-color-primary, #1a73e8);
        margin: 0 0 16px 0;
      }

      .section-icon {
        font-size: 20px;
        width: 20px;
        height: 20px;
      }

      .w-full {
        width: 100%;
      }

      .has-hint {
        margin-bottom: 10px;
      }

      .row-2 {
        display: flex;
        gap: 16px;
      }

      .w-half {
        flex: 1;
      }

      .verified-icon {
        color: var(--sys-color-primary, #1a73e8);
      }

      .invited-badge {
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 12px 16px;
        border-radius: 8px;
        background-color: var(--sys-color-secondary-container, #e8def8);
        color: var(--sys-color-on-secondary-container, #1d192b);
        margin-bottom: 16px;
      }

      .invited-icon {
        font-size: 28px;
        width: 28px;
        height: 28px;
      }

      .invited-label {
        font-size: 11px;
        text-transform: uppercase;
        letter-spacing: 0.5px;
        color: var(--sys-color-on-surface-variant, #5f6368);
      }

      .invited-name {
        margin: 0;
        font-size: 16px;
        font-weight: 600;
      }

      .affiliates-section {
        display: flex;
        flex-direction: column;
        margin-bottom: 16px;
        gap: 12px;
      }

      .affiliates-toggle-row {
        display: flex;
        align-items: center;
        padding: 4px 0;
      }

      .affiliates-expanded {
        display: flex;
        flex-direction: column;
      }

      .affiliates-label {
        font-size: 13px;
        font-weight: 500;
        color: var(--sys-color-on-surface, #202124);
      }

      .affiliate-input-row {
        display: flex;
        gap: 12px;
        align-items: center;
      }

      .flex-grow {
        flex: 1;
      }

      .add-affiliate-btn {
        width: 48px;
        min-width: 48px;
        height: 48px;
        padding: 0;
        border-radius: 50%;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        margin-bottom: 20px;

        mat-icon {
          margin: 0;
        }
      }

      .affiliates-chips {
        margin-top: 8px;
      }

      .affiliates-hint {
        font-size: 12px;
        color: var(--sys-color-on-surface-variant, #5f6368);
        margin-top: 4px;
      }

      .schedule-summary-card {
        padding: 16px;
        border-radius: 12px;
        background-color: var(--sys-color-surface-container, #f1f3f4);
        border: 1px dashed var(--sys-color-outline-variant, #dadce0);
        margin-top: 8px;
      }

      .schedule-header {
        display: flex;
        gap: 12px;
        align-items: center;
        margin-bottom: 8px;
      }

      .schedule-icon {
        color: var(--sys-color-primary, #1a73e8);
      }

      .schedule-title {
        margin: 0;
        font-size: 14px;
        font-weight: 600;
        color: var(--sys-color-on-surface, #202124);
      }

      .schedule-subtitle {
        font-size: 12px;
        color: var(--sys-color-on-surface-variant, #5f6368);
      }

      .schedule-note {
        display: block;
        font-size: 11px;
        color: var(--sys-color-on-surface-variant, #5f6368);
        font-style: italic;
      }

      .form-actions {
        display: flex;
        justify-content: flex-end;
        margin-top: 32px;
        padding-top: 16px;
        border-top: 1px solid var(--sys-color-outline-variant, #e0e0e0);
      }

      .submit-btn {
        height: 48px;
        padding: 0 28px;
        font-size: 15px;
        font-weight: 500;
        border-radius: 24px;
        display: flex;
        align-items: center;
        gap: 8px;
      }

      .btn-spinner {
        display: inline-block;
        margin-right: 8px;
      }
    `,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class OnboardingFormComponent implements OnInit {
  private readonly fb = inject(FormBuilder);
  private readonly authOnboarding = inject(AuthOnboardingService);

  readonly prefill = this.authOnboarding.prefill;
  readonly invitation = this.authOnboarding.invitation;
  readonly categories = this.authOnboarding.categories;
  readonly errorMessage = this.authOnboarding.errorMessage;
  readonly isSubmitting = () =>
    this.authOnboarding.flowStage() === 'SUBMITTING';

  readonly isInvited = computed(() => !!this.invitation()?.isInvited);

  readonly avatarLoadError = signal<boolean>(false);
  readonly enableAffiliates = signal<boolean>(false);
  readonly affiliates = signal<string[]>([]);
  readonly newAffiliateEmail = signal<string>('');

  form!: FormGroup;

  ngOnInit(): void {
    const pf = this.prefill();
    const inv = this.invitation();

    this.form = this.fb.group({
      email: [{ value: pf?.email || '', disabled: true }, [Validators.required, Validators.email]],
      nombres: [pf?.nombres || '', [Validators.required, Validators.minLength(2)]],
      apellidos: [pf?.apellidos || '', [Validators.required, Validators.minLength(2)]],
      cedula: ['', [Validators.required, Validators.pattern(/^\d{7,15}$/)]],
      celular: [pf?.celular || '', [Validators.required]],
      specialtyCategoryId: ['', [Validators.required]],
      profesion: ['', [Validators.required]],
      actoAdministrativo: [''],
      nombre_consultorio: [inv?.nombre_consultorio || ''],
      rol: [inv?.isInvited ? 'Medico_Afiliado' : 'Super_Admin'],
    });
  }

  onSpecialtyChange(categoryId: string): void {
    const found = this.categories().find((c) => c.categoryId === categoryId);
    if (found) {
      this.form.patchValue({
        profesion: found.name,
      });
    }
  }

  onToggleAffiliates(checked: boolean): void {
    this.enableAffiliates.set(checked);
    if (!checked) {
      this.affiliates.set([]);
      this.newAffiliateEmail.set('');
    }
  }

  onAffiliateInput(event: Event): void {
    const target = event.target as HTMLInputElement;
    this.newAffiliateEmail.set(target.value);
  }

  addAffiliate(event?: Event): void {
    if (event) {
      event.preventDefault();
    }
    const email = this.newAffiliateEmail().trim().toLowerCase();
    const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (email && emailPattern.test(email) && !this.affiliates().includes(email)) {
      this.affiliates.update((list) => [...list, email]);
      this.newAffiliateEmail.set('');
    }
  }

  removeAffiliate(email: string): void {
    this.affiliates.update((list) => list.filter((e) => e !== email));
  }

  onSubmit(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    const raw = this.form.getRawValue();
    const selectedCategory = this.categories().find(
      (c) => c.categoryId === raw.specialtyCategoryId
    );

    const specialtyCategory: ISpecialtyCategoryRef | undefined =
      selectedCategory
        ? {
            categoryId: selectedCategory.categoryId,
            name: selectedCategory.name,
            slug: selectedCategory.slug,
          }
        : undefined;

    const defaultSchedule: IWorkSchedule = {
      diasLaborales: ['LUNES', 'MARTES', 'MIERCOLES', 'JUEVES', 'VIERNES'],
      horaInicio: '08:00',
      horaFin: '17:00',
      recesoAlmuerzo: {
        inicio: '12:00',
        fin: '13:00',
      },
    };

    this.authOnboarding.completeRegistration({
      cedula: raw.cedula.trim(),
      nombres: raw.nombres.trim(),
      apellidos: raw.apellidos.trim(),
      celular: raw.celular.trim(),
      profesion: raw.profesion.trim(),
      specialtyCategory,
      actoAdministrativo: raw.actoAdministrativo?.trim() || undefined,
      nombre_consultorio: raw.nombre_consultorio?.trim() || undefined,
      correo_afiliados:
        this.enableAffiliates() && this.affiliates().length > 0
          ? this.affiliates()
          : undefined,
      rol: (raw.rol as UserRole) || undefined,
      horarioTrabajo: defaultSchedule,
    });
  }
}
