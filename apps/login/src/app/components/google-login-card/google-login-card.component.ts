import {
  ChangeDetectionStrategy,
  Component,
  inject,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { MatCardModule } from '@angular/material/card';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { AuthOnboardingService } from '../../services/auth-onboarding.service';

@Component({
  selector: 'app-google-login-card',
  standalone: true,
  imports: [
    CommonModule,
    MatCardModule,
    MatButtonModule,
    MatIconModule,
    MatProgressSpinnerModule,
  ],
  template: `
    <div class="login-container">
      <mat-card class="login-card" appearance="outlined">
        <!-- Header con identidad médica -->
        <mat-card-header class="login-header">
          <div class="brand-avatar">
            <mat-icon class="brand-icon">health_and_safety</mat-icon>
          </div>
          <mat-card-title class="login-title">Plataforma Médica & Consultorios</mat-card-title>
          <mat-card-subtitle class="login-subtitle">
            Gestión clínica integral, citas y procedimientos estéticos
          </mat-card-subtitle>
        </mat-card-header>

        <mat-card-content class="login-body">
          @if (errorMessage()) {
            <div class="error-banner" role="alert">
              <mat-icon class="error-icon">error_outline</mat-icon>
              <span class="error-text">{{ errorMessage() }}</span>
            </div>
          }

          @if (isExchanging()) {
            <div class="loading-state">
              <mat-spinner diameter="48"></mat-spinner>
              <p class="loading-text">Verificando cuenta con Google...</p>
              <span class="loading-hint">Conectando con tu consultorio médico</span>
            </div>
          } @else {
            <p class="login-description">
              Inicia sesión con tu cuenta corporativa o personal de Google para acceder a tu consultorio y sincronizar tu agenda automáticamente con Google Calendar.
            </p>

            <div class="actions-wrapper">
              <button
                mat-flat-button
                class="google-btn"
                (click)="onGoogleLogin()"
                type="button"
              >
                <!-- SVG Oficial de Google -->
                <svg
                  class="google-logo"
                  xmlns="http://www.w3.org/2000/svg"
                  viewBox="0 0 48 48"
                  width="20"
                  height="20"
                >
                  <path
                    fill="#EA4335"
                    d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                  />
                  <path
                    fill="#4285F4"
                    d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                  />
                  <path
                    fill="#34A853"
                    d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                  />
                </svg>
                <span>Ingresar con cuenta de Gmail</span>
              </button>
            </div>

            <div class="calendar-disclaimer">
              <mat-icon class="calendar-icon">event_available</mat-icon>
              <span>Sincronización en tiempo real con Google Calendar habilitada.</span>
            </div>
          }
        </mat-card-content>
      </mat-card>
    </div>
  `,
  styles: [
    `
      .login-container {
        display: flex;
        justify-content: center;
        align-items: center;
        min-height: calc(100vh - 120px);
        padding: 24px 16px;
        background-color: var(--sys-color-surface, #fafafa);
      }

      .login-card {
        width: 100%;
        max-width: 440px;
        border-radius: 16px;
        padding: 16px 8px 24px;
        background-color: var(--sys-color-surface-container-lowest, #ffffff);
        border: 1px solid var(--sys-color-outline-variant, #e0e0e0);
        box-shadow: 0 4px 12px rgba(0, 0, 0, 0.04);
      }

      .login-header {
        display: flex;
        flex-direction: column;
        align-items: center;
        text-align: center;
        padding-bottom: 16px;
      }

      .brand-avatar {
        display: flex;
        align-items: center;
        justify-content: center;
        width: 56px;
        height: 56px;
        border-radius: 50%;
        background-color: var(--sys-color-primary-container, #e8f0fe);
        color: var(--sys-color-primary, #1a73e8);
        margin-bottom: 16px;
      }

      .brand-icon {
        font-size: 32px;
        width: 32px;
        height: 32px;
      }

      .login-title {
        font-size: 20px;
        font-weight: 600;
        color: var(--sys-color-on-surface, #202124);
        margin: 0;
      }

      .login-subtitle {
        font-size: 13px;
        color: var(--sys-color-on-surface-variant, #5f6368);
        margin-top: 4px;
      }

      .login-body {
        padding: 0 16px;
      }

      .error-banner {
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 12px 16px;
        border-radius: 8px;
        background-color: var(--sys-color-error-container, #fce8e6);
        color: var(--sys-color-on-error-container, #c5221f);
        margin-bottom: 20px;
        font-size: 13px;
        line-height: 1.4;
      }

      .error-icon {
        font-size: 20px;
        width: 20px;
        height: 20px;
        flex-shrink: 0;
      }

      .loading-state {
        display: flex;
        flex-direction: column;
        align-items: center;
        padding: 32px 0;
        gap: 12px;
      }

      .loading-text {
        font-size: 15px;
        font-weight: 500;
        color: var(--sys-color-on-surface, #202124);
        margin: 0;
      }

      .loading-hint {
        font-size: 13px;
        color: var(--sys-color-on-surface-variant, #5f6368);
      }

      .login-description {
        font-size: 14px;
        line-height: 1.5;
        color: var(--sys-color-on-surface-variant, #5f6368);
        text-align: center;
        margin-bottom: 24px;
      }

      .actions-wrapper {
        display: flex;
        justify-content: center;
        width: 100%;
        margin-bottom: 24px;
      }

      .google-btn {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 12px;
        width: 100%;
        height: 48px;
        border-radius: 24px;
        font-size: 15px;
        font-weight: 500;
        background-color: var(--sys-color-surface-container, #f1f3f4);
        color: var(--sys-color-on-surface, #202124);
        border: 1px solid var(--sys-color-outline-variant, #dadce0);
        cursor: pointer;
        transition: background-color 0.2s ease, box-shadow 0.2s ease;
      }

      .google-btn:hover {
        background-color: var(--sys-color-surface-container-high, #e8eaed);
        box-shadow: 0 1px 3px rgba(60, 64, 67, 0.3);
      }

      .google-logo {
        flex-shrink: 0;
      }

      .calendar-disclaimer {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
        font-size: 12px;
        color: var(--sys-color-on-surface-variant, #5f6368);
        text-align: center;
      }

      .calendar-icon {
        font-size: 16px;
        width: 16px;
        height: 16px;
        color: var(--sys-color-primary, #1a73e8);
      }
    `,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GoogleLoginCardComponent {
  private readonly authOnboarding = inject(AuthOnboardingService);

  readonly errorMessage = this.authOnboarding.errorMessage;
  readonly isExchanging = () =>
    this.authOnboarding.flowStage() === 'EXCHANGING_CODE';

  onGoogleLogin(): void {
    this.authOnboarding.initiateGoogleLogin();
  }
}
