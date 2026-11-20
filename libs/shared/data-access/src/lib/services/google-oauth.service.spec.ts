import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import {
  GoogleOAuthService,
  OAUTH_STATE_KEY,
} from './google-oauth.service';
import { GOOGLE_CALENDAR_EVENTS_SCOPE } from '@nx-boilerplate/api-interfaces';

describe('GoogleOAuthService', () => {
  let service: GoogleOAuthService;

  beforeEach(() => {
    sessionStorage.clear();
    TestBed.configureTestingModule({
      providers: [GoogleOAuthService],
    });
    service = TestBed.inject(GoogleOAuthService);
  });

  afterEach(() => {
    sessionStorage.clear();
  });

  it('debe estar definido', () => {
    expect(service).toBeDefined();
  });

  describe('start (propósitos y scopes)', () => {
    it('debe configurar prompt=select_account y scopes básicos en purpose: login', () => {
      const navigateSpy = vi.spyOn(service, 'navigate').mockImplementation(() => {});

      // Forzar clientId
      (window as unknown as { GOOGLE_CLIENT_ID?: string })['GOOGLE_CLIENT_ID'] = 'google-client-test-id';

      service.start('login');

      expect(navigateSpy).toHaveBeenCalled();
      const url = new URL(navigateSpy.mock.calls[0][0]);
      expect(url.searchParams.get('prompt')).toBe('select_account');
      expect(url.searchParams.get('scope')).toBe('openid email profile');
      expect(url.searchParams.get('access_type')).toBe('offline');

      const rawStored = sessionStorage.getItem(OAUTH_STATE_KEY);
      expect(rawStored).toBeTruthy();
      const stored = JSON.parse(rawStored!);
      expect(stored.purpose).toBe('login');
      expect(stored.nonce).toBe(url.searchParams.get('state'));
    });

    it('debe configurar prompt=consent, scope calendar.events e include_granted_scopes en purpose: reauthorize', () => {
      const navigateSpy = vi.spyOn(service, 'navigate').mockImplementation(() => {});
      (window as unknown as { GOOGLE_CLIENT_ID?: string })['GOOGLE_CLIENT_ID'] = 'google-client-test-id';

      service.start('reauthorize', {
        loginHint: 'dr.pedro@clinica.com',
        returnUrl: '/agendador-citas',
      });

      const url = new URL(navigateSpy.mock.calls[0][0]);
      expect(url.searchParams.get('prompt')).toBe('consent');
      expect(url.searchParams.get('scope')).toContain(GOOGLE_CALENDAR_EVENTS_SCOPE);
      expect(url.searchParams.get('include_granted_scopes')).toBe('true');
      expect(url.searchParams.get('login_hint')).toBe('dr.pedro@clinica.com');

      const stored = JSON.parse(sessionStorage.getItem(OAUTH_STATE_KEY)!);
      expect(stored.purpose).toBe('reauthorize');
      expect(stored.returnUrl).toBe('/agendador-citas');
    });

    it('debe simular redirección mock cuando no hay GOOGLE_CLIENT_ID configurado', () => {
      const navigateSpy = vi.spyOn(service, 'navigate').mockImplementation(() => {});
      delete (window as unknown as { GOOGLE_CLIENT_ID?: string })['GOOGLE_CLIENT_ID'];

      service.start('login');

      expect(navigateSpy).toHaveBeenCalled();
      expect(navigateSpy.mock.calls[0][0]).toContain('/login?code=');
    });
  });

  describe('consumeState', () => {
    it('debe consumir el state y retornar el propósito de un solo uso si coincide el nonce', () => {
      sessionStorage.setItem(
        OAUTH_STATE_KEY,
        JSON.stringify({ nonce: 'nonce-seguro-123', purpose: 'reauthorize', returnUrl: '/dashboard' })
      );

      const result = service.consumeState('nonce-seguro-123');

      expect(result).toEqual({ purpose: 'reauthorize', returnUrl: '/dashboard' });
      // Un solo uso (se limpia para evitar replay attack)
      expect(sessionStorage.getItem(OAUTH_STATE_KEY)).toBeNull();
    });

    it('debe retornar null y limpiar el almacenamiento si el nonce no coincide (intento de CSRF)', () => {
      sessionStorage.setItem(
        OAUTH_STATE_KEY,
        JSON.stringify({ nonce: 'nonce-original', purpose: 'login' })
      );

      const result = service.consumeState('nonce-atacante');

      expect(result).toBeNull();
      expect(sessionStorage.getItem(OAUTH_STATE_KEY)).toBeNull();
    });

    it('debe retornar null si no hay state almacenado o el devuelto es nulo', () => {
      expect(service.consumeState(null)).toBeNull();
      expect(service.consumeState('cualquiera')).toBeNull();
    });
  });
});
