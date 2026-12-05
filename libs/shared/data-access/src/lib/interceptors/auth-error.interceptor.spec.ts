import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import {
  HttpClient,
  HttpErrorResponse,
  provideHttpClient,
  withInterceptors,
} from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { Router } from '@angular/router';
import { SessionStateService } from '../services/session-state.service';
import { authErrorInterceptor } from './auth-error.interceptor';
import { IAuthSessionResponse } from '@nx-boilerplate/api-interfaces';

const mockSession: IAuthSessionResponse = {
  accessToken: 'jwt-token-active',
  user: {
    email: 'medico@clinica.com',
    nombre_completo: 'Dr. Test',
    nombres: 'Dr.',
    apellidos: 'Test',
    consultorioId: 'consultorio-001',
    nombre_consultorio: 'Clínica Principal',
    rol: 'Super_Admin',
    customPermissions: [],
    isCalendarLinked: true,
    status: 'ACTIVE',
  },
  workspace: {
    consultorioId: 'consultorio-001',
    nombre_consultorio: 'Clínica Principal',
  },
};

describe('authErrorInterceptor', () => {
  let httpClient: HttpClient;
  let httpTesting: HttpTestingController;
  let sessionState: SessionStateService;
  let router: Router;

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authErrorInterceptor])),
        provideHttpClientTesting(),
      ],
    });

    httpClient = TestBed.inject(HttpClient);
    httpTesting = TestBed.inject(HttpTestingController);
    sessionState = TestBed.inject(SessionStateService);
    router = TestBed.inject(Router);
  });

  afterEach(() => {
    httpTesting.verify();
    localStorage.clear();
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it('debe limpiar sesión, sessionStorage y redirigir a /login ante un error 401 en un endpoint protegido', () => {
    sessionState.setSession(mockSession);
    expect(sessionState.isAuthenticated()).toBe(true);

    sessionStorage.setItem('calendar_relink_dismissed', '1');
    sessionStorage.setItem('oauth_state', '{"nonce":"123"}');

    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    // Simula que la ruta actual es /dashboard
    Object.defineProperty(router, 'url', { value: '/dashboard', configurable: true });

    let caughtError: unknown;
    httpClient.get('/api/patients').subscribe({
      error: (err) => {
        caughtError = err;
      },
    });

    const req = httpTesting.expectOne('/api/patients');
    req.flush('Unauthorized', { status: 401, statusText: 'Unauthorized' });

    expect(sessionState.isAuthenticated()).toBe(false);
    expect(sessionState.session()).toBeNull();
    expect(sessionStorage.getItem('calendar_relink_dismissed')).toBeNull();
    expect(sessionStorage.getItem('oauth_state')).toBeNull();
    expect(navigateSpy).toHaveBeenCalledWith(['/login'], { replaceUrl: true });
    expect(caughtError).toBeInstanceOf(HttpErrorResponse);
  });

  it('NO debe alterar la sesión ni redirigir ante un 401 en /auth/login', () => {
    sessionState.setSession(mockSession);
    const navigateSpy = vi.spyOn(router, 'navigate');

    let caughtError: unknown;
    httpClient.post('/api/auth/login', {}).subscribe({
      error: (err) => {
        caughtError = err;
      },
    });

    const req = httpTesting.expectOne('/api/auth/login');
    req.flush('Credenciales inválidas', { status: 401, statusText: 'Unauthorized' });

    expect(sessionState.isAuthenticated()).toBe(true);
    expect(navigateSpy).not.toHaveBeenCalled();
    expect(caughtError).toBeInstanceOf(HttpErrorResponse);
  });

  it('NO debe alterar la sesión ni redirigir ante un 401 en /auth/logout', () => {
    sessionState.setSession(mockSession);
    const navigateSpy = vi.spyOn(router, 'navigate');

    httpClient.post('/api/auth/logout', {}).subscribe({
      error: () => {},
    });

    const req = httpTesting.expectOne('/api/auth/logout');
    req.flush('Token no presente', { status: 401, statusText: 'Unauthorized' });

    expect(sessionState.isAuthenticated()).toBe(true);
    expect(navigateSpy).not.toHaveBeenCalled();
  });

  it('NO debe navegar si el usuario ya se encuentra en la ruta /login', () => {
    sessionState.setSession(mockSession);
    const navigateSpy = vi.spyOn(router, 'navigate');
    Object.defineProperty(router, 'url', { value: '/login', configurable: true });

    httpClient.get('/api/clinical-records/123').subscribe({
      error: () => {},
    });

    const req = httpTesting.expectOne('/api/clinical-records/123');
    req.flush('Token expirado', { status: 401, statusText: 'Unauthorized' });

    expect(sessionState.isAuthenticated()).toBe(false);
    expect(navigateSpy).not.toHaveBeenCalled();
  });

  it('debe permitir que respuestas 200 y otros errores HTTP pasen sin modificar la sesión', () => {
    sessionState.setSession(mockSession);
    const navigateSpy = vi.spyOn(router, 'navigate');

    // 200 OK
    let responseData: unknown;
    httpClient.get('/api/test-ok').subscribe({
      next: (data) => {
        responseData = data;
      },
    });
    httpTesting.expectOne('/api/test-ok').flush({ success: true });
    expect(responseData).toEqual({ success: true });
    expect(sessionState.isAuthenticated()).toBe(true);

    // 403 Forbidden
    httpClient.get('/api/test-403').subscribe({
      error: () => {},
    });
    httpTesting.expectOne('/api/test-403').flush('Forbidden', { status: 403, statusText: 'Forbidden' });
    expect(sessionState.isAuthenticated()).toBe(true);
    expect(navigateSpy).not.toHaveBeenCalled();
  });
});
