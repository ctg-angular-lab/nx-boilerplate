import { Injectable, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import {
  IApiResponse,
  IAreaCode,
  IAuthSessionResponse,
  ICompleteRegistrationRequest,
  IGoogleInvitationContext,
  IGooglePreFillProfile,
  IGooglePreFillResponse,
  IMedicalCategory,
} from '@nx-boilerplate/api-interfaces';
import { API_BASE_URL, SessionStateService } from '@nx-boilerplate/data-access';

export type AuthFlowStage =
  | 'WELCOME'
  | 'EXCHANGING_CODE'
  | 'ONBOARDING_FORM'
  | 'SUBMITTING';

@Injectable({
  providedIn: 'root',
})
export class AuthOnboardingService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = inject(API_BASE_URL);
  private readonly sessionState = inject(SessionStateService);
  private readonly router = inject(Router);

  private resolveUrl(path: string): string {
    const cleanBase = this.baseUrl.replace(/\/+$/, '');
    const cleanPath = path.startsWith('/') ? path : `/${path}`;
    return `${cleanBase}${cleanPath}`;
  }

  private unwrapData<T>(res: T | IApiResponse<T>): T {
    if (
      res &&
      typeof res === 'object' &&
      'data' in res &&
      (res as IApiResponse<T>).data !== undefined
    ) {
      return (res as IApiResponse<T>).data as T;
    }
    return res as T;
  }

  // Señales de reactividad del flujo
  readonly flowStage = signal<AuthFlowStage>('WELCOME');
  readonly onboardingToken = signal<string | null>(null);
  readonly prefill = signal<IGooglePreFillProfile | null>(null);
  readonly invitation = signal<IGoogleInvitationContext | null>(null);
  readonly categories = signal<IMedicalCategory[]>([]);
  readonly areaCodes = signal<IAreaCode[]>([]);
  readonly errorMessage = signal<string | null>(null);
  readonly isLoadingCatalogs = signal<boolean>(false);

  /**
   * Inicia el flujo de OAuth 2.0 con Google protegiendo contra CSRF
   */
  initiateGoogleLogin(): void {
    this.errorMessage.set(null);
    const state = crypto.randomUUID();
    sessionStorage.setItem('oauth_state', state);

    const clientId =
      (window as unknown as { GOOGLE_CLIENT_ID?: string })['GOOGLE_CLIENT_ID'] ||
      '';
    const redirectUri = encodeURIComponent(window.location.origin + '/login');
    const scope = encodeURIComponent(
      'openid email profile https://www.googleapis.com/auth/calendar'
    );

    if (clientId) {
      const googleAuthUrl = `https://accounts.google.com/o/oauth2/v2/auth?response_type=code&client_id=${clientId}&redirect_uri=${redirectUri}&scope=${scope}&access_type=offline&prompt=consent&state=${state}`;
      this.navigateToExternalUrl(googleAuthUrl);
    } else {
      // Modo desarrollo / prueba local cuando no hay Google Client ID configurado en el navegador
      // Simulamos la redirección hacia el callback con un código demo codificado
      const mockPayload = {
        email: 'doctor.demo@consultorio.com',
        given_name: 'Dr. Alejandro',
        family_name: 'Botero',
        picture: 'https://images.unsplash.com/photo-1622253692010-333f2da6031d?w=150',
      };
      const mockCode = btoa(JSON.stringify(mockPayload));
      this.navigateToExternalUrl(
        `${window.location.origin}/login?code=${mockCode}&state=${state}`
      );
    }
  }

  /**
   * Redirección externa abstraída para facilitar testing
   */
  navigateToExternalUrl(url: string): void {
    if (typeof window !== 'undefined') {
      window.location.href = url;
    }
  }

  /**
   * Procesa el callback recibido de Google OAuth validando el state CSRF
   */
  exchangeGoogleCode(code: string, returnedState: string | null): void {
    const storedState = sessionStorage.getItem('oauth_state');
    sessionStorage.removeItem('oauth_state');

    // 1. Verificación CSRF State
    if (!returnedState || returnedState !== storedState) {
      this.errorMessage.set(
        'Error de seguridad: el token CSRF (state) no coincide o la sesión ha expirado. Por favor, intenta ingresar nuevamente.'
      );
      this.flowStage.set('WELCOME');
      return;
    }

    this.flowStage.set('EXCHANGING_CODE');
    this.errorMessage.set(null);

    const redirectUri = `${window.location.origin}/login`;

    this.http
      .post<IGooglePreFillResponse | IApiResponse<IGooglePreFillResponse>>(
        this.resolveUrl('/api/auth/google/exchange'),
        {
          code,
          redirectUri,
        }
      )
      .subscribe({
        next: (rawResponse) => {
          const response = this.unwrapData(rawResponse);
          if (response.isRegistered && response.session) {
            // Usuario ya registrado con sesión activa directa
            this.sessionState.setSession(response.session);
            this.router.navigate(['/dashboard']);
          } else {
            // Usuario nuevo o invitado que debe completar onboarding
            this.onboardingToken.set(response.onboardingToken || null);
            this.prefill.set(response.prefill || null);
            this.invitation.set(response.invitation || null);
            this.loadCatalogs();
            this.flowStage.set('ONBOARDING_FORM');
          }
        },
        error: (err) => {
          this.flowStage.set('WELCOME');
          this.errorMessage.set(
            err.error?.message ||
              'No fue posible verificar tu cuenta con Google. Por favor intenta nuevamente.'
          );
        },
      });
  }

  /**
   * Carga los catálogos necesarios para el formulario de onboarding
   */
  loadCatalogs(): void {
    this.isLoadingCatalogs.set(true);

    this.http
      .get<IMedicalCategory[] | IApiResponse<IMedicalCategory[]>>(
        this.resolveUrl('/api/categories')
      )
      .subscribe({
        next: (res) => {
          this.categories.set(this.unwrapData(res) || []);
        },
        error: () => {
          this.categories.set([]);
        },
      });

    this.http
      .get<IAreaCode[] | IApiResponse<IAreaCode[]>>(
        this.resolveUrl('/api/area-codes')
      )
      .subscribe({
        next: (res) => {
          this.areaCodes.set(this.unwrapData(res) || []);
          this.isLoadingCatalogs.set(false);
        },
        error: () => {
          this.areaCodes.set([]);
          this.isLoadingCatalogs.set(false);
        },
      });
  }

  /**
   * Envía el formulario para completar el registro y crear el consultorio en transacción ACID
   */
  completeRegistration(
    formData: Omit<ICompleteRegistrationRequest, 'onboardingToken'>
  ): void {
    const token = this.onboardingToken();
    if (!token) {
      this.errorMessage.set('Token de sesión no disponible. Por favor reinicia el login.');
      this.flowStage.set('WELCOME');
      return;
    }

    this.flowStage.set('SUBMITTING');
    this.errorMessage.set(null);

    const payload: ICompleteRegistrationRequest = {
      ...formData,
      onboardingToken: token,
    };

    this.http
      .post<IAuthSessionResponse | IApiResponse<IAuthSessionResponse>>(
        this.resolveUrl('/api/auth/register'),
        payload
      )
      .subscribe({
        next: (rawResponse) => {
          const sessionResponse = this.unwrapData(rawResponse);
          this.sessionState.setSession(sessionResponse);
          this.router.navigate(['/dashboard']);
        },
        error: (err) => {
          this.flowStage.set('ONBOARDING_FORM');
          this.errorMessage.set(
            err.error?.message ||
              'Ocurrió un error al registrar el consultorio. Verifica los datos e intenta nuevamente.'
          );
        },
      });
  }
}
