import { Injectable } from '@angular/core';
import { GOOGLE_CALENDAR_EVENTS_SCOPE } from '@nx-boilerplate/api-interfaces';

/**
 * login        → autenticación recurrente silenciosa (scopes básicos, sin pantalla de permisos)
 * onboarding   → usuario nuevo: pide consentimiento de Calendar para obtener refresh_token
 * reauthorize  → autorización incremental tras revocación del token
 */
export type OAuthPurpose = 'login' | 'onboarding' | 'reauthorize';

export const OAUTH_STATE_KEY = 'oauth_state';

interface StoredOAuthState {
  nonce: string;
  purpose: OAuthPurpose;
  returnUrl?: string;
}

export interface StartOAuthOptions {
  loginHint?: string;
  returnUrl?: string;
}

@Injectable({ providedIn: 'root' })
export class GoogleOAuthService {
  private static readonly BASIC_SCOPES = 'openid email profile';

  /**
   * Inicia el flujo OAuth 2.0 protegido con state CSRF.
   * El propósito vive en sessionStorage (no en la URL) para que no pueda forjarse.
   */
  start(purpose: OAuthPurpose, options: StartOAuthOptions = {}): void {
    const nonce = crypto.randomUUID();
    const stored: StoredOAuthState = {
      nonce,
      purpose,
      returnUrl: options.returnUrl,
    };
    sessionStorage.setItem(OAUTH_STATE_KEY, JSON.stringify(stored));

    const clientId =
      (window as unknown as { GOOGLE_CLIENT_ID?: string })['GOOGLE_CLIENT_ID'] ||
      '';

    if (!clientId) {
      // Modo desarrollo sin Client ID: simula el callback con un código demo
      const mockPayload = {
        email: 'doctor.demo@consultorio.com',
        given_name: 'Dr. Alejandro',
        family_name: 'Botero',
        picture:
          'https://images.unsplash.com/photo-1622253692010-333f2da6031d?w=150',
        refresh_token: purpose === 'login' ? undefined : 'mock-dev-refresh-token',
      };
      this.navigate(
        `${window.location.origin}/login?code=${btoa(JSON.stringify(mockPayload))}&state=${nonce}`
      );
      return;
    }

    const params = new URLSearchParams({
      response_type: 'code',
      client_id: clientId,
      redirect_uri: `${window.location.origin}/login`,
      access_type: 'offline',
      state: nonce,
    });

    if (purpose === 'login') {
      params.set('scope', GoogleOAuthService.BASIC_SCOPES);
      params.set('prompt', 'select_account');
    } else {
      params.set(
        'scope',
        `${GoogleOAuthService.BASIC_SCOPES} ${GOOGLE_CALENDAR_EVENTS_SCOPE}`
      );
      params.set('prompt', 'consent');
      params.set('include_granted_scopes', 'true');
      if (options.loginHint) {
        params.set('login_hint', options.loginHint);
      }
    }

    this.navigate(
      `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`
    );
  }

  /**
   * Valida el state devuelto por Google contra el almacenado (un solo uso).
   * Retorna el propósito/returnUrl legítimos o null si hay mismatch (posible CSRF).
   */
  consumeState(
    returnedState: string | null
  ): { purpose: OAuthPurpose; returnUrl?: string } | null {
    const raw = sessionStorage.getItem(OAUTH_STATE_KEY);
    sessionStorage.removeItem(OAUTH_STATE_KEY);
    if (!raw || !returnedState) {
      return null;
    }
    try {
      const stored = JSON.parse(raw) as StoredOAuthState;
      if (stored.nonce !== returnedState) {
        return null;
      }
      return { purpose: stored.purpose, returnUrl: stored.returnUrl };
    } catch {
      return null;
    }
  }

  /** Redirección abstraída para facilitar testing */
  navigate(url: string): void {
    if (typeof window !== 'undefined') {
      window.location.href = url;
    }
  }
}
