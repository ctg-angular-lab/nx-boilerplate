import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { CalendarLinkService } from './calendar-link.service';
import { SessionStateService } from './session-state.service';
import { GoogleOAuthService } from './google-oauth.service';
import { API_BASE_URL } from '../tokens/api-base-url.token';

describe('CalendarLinkService', () => {
  let service: CalendarLinkService;
  let httpTesting: HttpTestingController;
  let sessionState: SessionStateService;
  let oauthService: GoogleOAuthService;

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();

    TestBed.configureTestingModule({
      providers: [
        CalendarLinkService,
        SessionStateService,
        GoogleOAuthService,
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: API_BASE_URL,
          useValue: 'http://localhost:3000',
        },
      ],
    });

    service = TestBed.inject(CalendarLinkService);
    httpTesting = TestBed.inject(HttpTestingController);
    sessionState = TestBed.inject(SessionStateService);
    oauthService = TestBed.inject(GoogleOAuthService);
  });

  afterEach(() => {
    httpTesting.verify();
    localStorage.clear();
    sessionStorage.clear();
  });

  it('debe refrescar la sesión consultando GET /api/auth/session y actualizar patchSession', () => {
    sessionState.setSession({
      accessToken: 'token-actual',
      user: {
        email: 'doc@clinica.com',
        isCalendarLinked: true,
        rol: 'Super_Admin',
      } as never,
      workspace: { consultorioId: 'c-01', nombre_consultorio: 'Consultorio A' },
    });

    service.refreshSession().subscribe((res) => {
      expect(res.user.isCalendarLinked).toBe(false);
    });

    const req = httpTesting.expectOne('http://localhost:3000/api/auth/session');
    expect(req.request.method).toBe('GET');

    req.flush({
      user: {
        email: 'doc@clinica.com',
        isCalendarLinked: false,
      },
      workspace: { consultorioId: 'c-01', nombre_consultorio: 'Consultorio A', hasAffiliates: true },
    });

    // Validar que se actualizó reactivamente el signal en SessionStateService
    expect(sessionState.currentUser()?.isCalendarLinked).toBe(false);
    expect(sessionState.currentWorkspace()?.hasAffiliates).toBe(true);
  });

  it('debe enviar el código de autorización a POST /api/auth/google/reauthorize-calendar y re-vincular', () => {
    sessionState.setSession({
      accessToken: 'token-actual',
      user: {
        email: 'doc@clinica.com',
        isCalendarLinked: false,
        rol: 'Super_Admin',
      } as never,
      workspace: { consultorioId: 'c-01', nombre_consultorio: 'Consultorio A' },
    });

    service.reauthorize('google-code-xyz').subscribe((res) => {
      expect(res.isCalendarLinked).toBe(true);
    });

    const req = httpTesting.expectOne(
      'http://localhost:3000/api/auth/google/reauthorize-calendar'
    );
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({
      code: 'google-code-xyz',
      redirectUri: `${window.location.origin}/login`,
    });

    req.flush({
      isCalendarLinked: true,
      user: { email: 'doc@clinica.com', isCalendarLinked: true },
    });

    expect(sessionState.currentUser()?.isCalendarLinked).toBe(true);
  });

  it('debe iniciar el flujo OAuth de re-vinculación con loginHint del usuario activo', () => {
    sessionState.setSession({
      accessToken: 'token-actual',
      user: {
        email: 'dra.valeria@clinica.com',
        isCalendarLinked: false,
      } as never,
      workspace: { consultorioId: 'c-01', nombre_consultorio: 'Consultorio A' },
    });

    const oauthSpy = vi.spyOn(oauthService, 'start').mockImplementation(() => {});

    service.startRelink('/dashboard');

    expect(oauthSpy).toHaveBeenCalledWith('reauthorize', {
      loginHint: 'dra.valeria@clinica.com',
      returnUrl: '/dashboard',
    });
  });
});
