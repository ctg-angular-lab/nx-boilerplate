import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { Router, UrlTree, provideRouter } from '@angular/router';
import { SessionStateService } from '../services/session-state.service';
import { authGuard } from './auth.guard';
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

describe('authGuard', () => {
  let sessionState: SessionStateService;
  let router: Router;

  beforeEach(() => {
    localStorage.clear();

    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
      ],
    });

    sessionState = TestBed.inject(SessionStateService);
    router = TestBed.inject(Router);
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('debe permitir la activación de la ruta (retorna true) cuando el usuario está autenticado', () => {
    sessionState.setSession(mockSession);
    expect(sessionState.isAuthenticated()).toBe(true);

    const result = TestBed.runInInjectionContext(() => authGuard({} as any, {} as any));

    expect(result).toBe(true);
  });

  it('debe denegar la activación y retornar UrlTree hacia /login cuando no hay sesión activa', () => {
    expect(sessionState.isAuthenticated()).toBe(false);

    const result = TestBed.runInInjectionContext(() => authGuard({} as any, {} as any));

    expect(result).toBeInstanceOf(UrlTree);
    expect((result as UrlTree).toString()).toBe('/login');
  });
});
