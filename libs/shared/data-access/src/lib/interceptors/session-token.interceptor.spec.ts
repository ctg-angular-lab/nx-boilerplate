import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { TestBed } from '@angular/core/testing';
import {
  HttpClient,
  provideHttpClient,
  withInterceptors,
} from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { SessionStateService } from '../services/session-state.service';
import { sessionTokenInterceptor } from './session-token.interceptor';
import { IAuthSessionResponse } from '@nx-boilerplate/api-interfaces';

const mockSession: IAuthSessionResponse = {
  accessToken: 'jwt-token-xyz',
  user: {
    email: 'dra.botero@gmail.com',
    nombre_completo: 'Mariana Botero',
    nombres: 'Mariana',
    apellidos: 'Botero',
    consultorioId: 'consultorio-002',
    nombre_consultorio: 'Clínica Estética',
    rol: 'Super_Admin',
    customPermissions: [],
    isCalendarLinked: true,
    status: 'ACTIVE',
  },
  workspace: {
    consultorioId: 'consultorio-002',
    nombre_consultorio: 'Clínica Estética',
  },
};

describe('sessionTokenInterceptor', () => {
  let httpClient: HttpClient;
  let httpTesting: HttpTestingController;
  let sessionState: SessionStateService;

  beforeEach(() => {
    localStorage.clear();

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([sessionTokenInterceptor])),
        provideHttpClientTesting(),
      ],
    });

    httpClient = TestBed.inject(HttpClient);
    httpTesting = TestBed.inject(HttpTestingController);
    sessionState = TestBed.inject(SessionStateService);
  });

  afterEach(() => {
    httpTesting.verify();
    localStorage.clear();
  });

  it('no debe inyectar headers de autenticación si no hay sesión activa', () => {
    httpClient.get('/api/test').subscribe();

    const req = httpTesting.expectOne('/api/test');
    expect(req.request.headers.has('Authorization')).toBe(false);
    expect(req.request.headers.has('X-Consultorio-Id')).toBe(false);
    req.flush({});
  });

  it('debe inyectar Authorization Bearer y X-Consultorio-Id cuando existe sesión activa', () => {
    sessionState.setSession(mockSession);

    httpClient.get('/api/test').subscribe();

    const req = httpTesting.expectOne('/api/test');
    expect(req.request.headers.get('Authorization')).toBe('Bearer jwt-token-xyz');
    expect(req.request.headers.get('X-Consultorio-Id')).toBe('consultorio-002');
    req.flush({});
  });

  it('no debe sobrescribir un header Authorization o X-Consultorio-Id preexistente', () => {
    sessionState.setSession(mockSession);

    httpClient
      .get('/api/test', {
        headers: {
          Authorization: 'Bearer token-manual',
          'X-Consultorio-Id': 'consultorio-custom',
        },
      })
      .subscribe();

    const req = httpTesting.expectOne('/api/test');
    expect(req.request.headers.get('Authorization')).toBe('Bearer token-manual');
    expect(req.request.headers.get('X-Consultorio-Id')).toBe('consultorio-custom');
    req.flush({});
  });

  it('debe cancelar peticiones clínicas ordinarias en vuelo cuando se invoca clearSession()', () => {
    sessionState.setSession(mockSession);

    let completed = false;
    let nextCalled = false;

    httpClient.get('/api/patients').subscribe({
      next: () => {
        nextCalled = true;
      },
      complete: () => {
        completed = true;
      },
    });

    const req = httpTesting.expectOne('/api/patients');
    expect(req.cancelled).toBe(false);

    // Disparar logout mientras la petición sigue pendiente
    sessionState.clearSession();

    expect(req.cancelled).toBe(true);
    expect(nextCalled).toBe(false);
    expect(completed).toBe(true);
  });

  it('NO debe cancelar peticiones hacia /auth/logout cuando se invoca clearSession()', () => {
    sessionState.setSession(mockSession);

    let responseReceived = false;

    httpClient.post('/api/auth/logout', {}).subscribe({
      next: () => {
        responseReceived = true;
      },
    });

    const req = httpTesting.expectOne('/api/auth/logout');
    expect(req.cancelled).toBe(false);

    // Disparar logout reactivo
    sessionState.clearSession();

    // La petición /auth/logout no debe ser abortada por takeUntil
    expect(req.cancelled).toBe(false);

    req.flush({ success: true });
    expect(responseReceived).toBe(true);
  });
});
