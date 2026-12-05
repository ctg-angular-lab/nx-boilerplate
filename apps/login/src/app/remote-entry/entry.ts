import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  inject,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute } from '@angular/router';
import { AuthOnboardingService } from '../services/auth-onboarding.service';
import { GoogleLoginCardComponent } from '../components/google-login-card/google-login-card.component';
import { OnboardingFormComponent } from '../components/onboarding-form/onboarding-form.component';

@Component({
  selector: 'app-login-entry',
  standalone: true,
  imports: [
    CommonModule,
    GoogleLoginCardComponent,
    OnboardingFormComponent,
  ],
  template: `
    <main class="login-page">
      @if (flowStage() === 'WELCOME' || flowStage() === 'EXCHANGING_CODE') {
        <app-google-login-card></app-google-login-card>
      } @else if (flowStage() === 'ONBOARDING_FORM' || flowStage() === 'SUBMITTING') {
        <app-onboarding-form></app-onboarding-form>
      }
    </main>
  `,
  styles: [
    `
      .login-page {
        min-height: 100vh;
        width: 100%;
        background-color: var(--sys-color-surface, #fafafa);
      }
    `,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RemoteEntry implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly authOnboarding = inject(AuthOnboardingService);

  readonly flowStage = this.authOnboarding.flowStage;

  ngOnInit(): void {
    const code = this.route.snapshot.queryParamMap.get('code');
    const state = this.route.snapshot.queryParamMap.get('state');

    if (code) {
      // Limpiar query params de la barra de direcciones para evitar re-envíos
      if (typeof window !== 'undefined' && window.history) {
        window.history.replaceState({}, document.title, window.location.pathname);
      }
      this.authOnboarding.exchangeGoogleCode(code, state);
    }
  }
}
