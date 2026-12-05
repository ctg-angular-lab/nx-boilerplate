import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { IAuthSessionResponse } from '@nx-boilerplate/api-interfaces';
import {
  SESSION_STORAGE_KEY,
  SessionStateService,
} from './session-state.service';

const mockSession: IAuthSessionResponse = {
  accessToken: 'jwt-token-123',
  user: {
    email: 'dra.botero@gmail.com',
    cedula: '12345678',
    nombre_completo: 'Mariana Botero Giraldo',
    nombres: 'Mariana',
    apellidos: 'Botero Giraldo',
    celular: '+573001234567',
    avatarUrl: 'https://avatar.url',
    consultorioId: 'consultorio-001',
    nombre_consultorio: 'Clínica Botero',
    rol: 'Super_Admin',
    customPermissions: [],
    isCalendarLinked: true,
    status: 'ACTIVE',
  },
  workspace: {
    consultorioId: 'consultorio-001',
    nombre_consultorio: 'Clínica Botero',
  },
};

describe('SessionStateService', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('debe inicializarse con valores nulos cuando no hay sesión en localStorage', () => {
    const service = TestBed.inject(SessionStateService);

    expect(service.session()).toBeNull();
    expect(service.currentUser()).toBeNull();
    expect(service.currentWorkspace()).toBeNull();
    expect(service.consultorioId()).toBeNull();
    expect(service.nombreConsultorio()).toBeNull();
    expect(service.accessToken()).toBeNull();
    expect(service.isAuthenticated()).toBe(false);
    expect(service.userRole()).toBeNull();
    expect(service.isSuperAdmin()).toBe(false);
  });

  it('debe guardar la sesión en localStorage y actualizar las señales reactivas al invocar setSession', () => {
    const service = TestBed.inject(SessionStateService);

    service.setSession(mockSession);

    expect(service.session()).toEqual(mockSession);
    expect(service.currentUser()?.email).toBe('dra.botero@gmail.com');
    expect(service.currentWorkspace()?.nombre_consultorio).toBe('Clínica Botero');
    expect(service.consultorioId()).toBe('consultorio-001');
    expect(service.nombreConsultorio()).toBe('Clínica Botero');
    expect(service.accessToken()).toBe('jwt-token-123');
    expect(service.isAuthenticated()).toBe(true);
    expect(service.userRole()).toBe('Super_Admin');
    expect(service.isSuperAdmin()).toBe(true);

    const stored = JSON.parse(localStorage.getItem(SESSION_STORAGE_KEY) || '{}');
    expect(stored.accessToken).toBe('jwt-token-123');
  });

  it('debe calcular isSuperAdmin como false cuando el rol es Medico_Afiliado', () => {
    const service = TestBed.inject(SessionStateService);
    const affiliateSession: IAuthSessionResponse = {
      ...mockSession,
      user: {
        ...mockSession.user,
        rol: 'Medico_Afiliado',
      },
    };

    service.setSession(affiliateSession);

    expect(service.userRole()).toBe('Medico_Afiliado');
    expect(service.isSuperAdmin()).toBe(false);
  });

  it('debe limpiar las señales y remover la clave de localStorage al invocar clearSession', () => {
    const service = TestBed.inject(SessionStateService);

    service.setSession(mockSession);
    expect(service.isAuthenticated()).toBe(true);

    let emitted = false;
    service.loggedOut$.subscribe(() => {
      emitted = true;
    });

    service.clearSession();

    expect(service.session()).toBeNull();
    expect(service.currentUser()).toBeNull();
    expect(service.consultorioId()).toBeNull();
    expect(service.isAuthenticated()).toBe(false);
    expect(localStorage.getItem(SESSION_STORAGE_KEY)).toBeNull();
    expect(emitted).toBe(true);
  });

  it('debe limpiar las señales sin borrar localStorage cuando removeStorage es false', () => {
    const service = TestBed.inject(SessionStateService);
    service.setSession(mockSession);

    let emitted = false;
    service.loggedOut$.subscribe(() => {
      emitted = true;
    });

    service.clearSession({ removeStorage: false });

    expect(service.session()).toBeNull();
    expect(service.isAuthenticated()).toBe(false);
    expect(localStorage.getItem(SESSION_STORAGE_KEY)).not.toBeNull();
    expect(emitted).toBe(true);
  });

  it('debe sincronizar el cierre de sesión al recibir un evento storage con newValue nulo', () => {
    const service = TestBed.inject(SessionStateService);
    service.setSession(mockSession);
    expect(service.isAuthenticated()).toBe(true);

    let emitted = false;
    service.loggedOut$.subscribe(() => {
      emitted = true;
    });

    // Simula StorageEvent emitido por otra pestaña al hacer logout
    const storageEvent = new StorageEvent('storage', {
      key: SESSION_STORAGE_KEY,
      newValue: null,
      oldValue: JSON.stringify(mockSession),
    });
    window.dispatchEvent(storageEvent);

    expect(service.session()).toBeNull();
    expect(service.isAuthenticated()).toBe(false);
    expect(emitted).toBe(true);
  });

  it('debe rehidratar la sesión al recibir un evento storage con una nueva sesión iniciada en otra pestaña', () => {
    const service = TestBed.inject(SessionStateService);
    expect(service.isAuthenticated()).toBe(false);

    const storageEvent = new StorageEvent('storage', {
      key: SESSION_STORAGE_KEY,
      newValue: JSON.stringify(mockSession),
    });
    window.dispatchEvent(storageEvent);

    expect(service.isAuthenticated()).toBe(true);
    expect(service.accessToken()).toBe('jwt-token-123');
    expect(service.currentUser()?.email).toBe('dra.botero@gmail.com');
  });

  it('debe calcular needsCalendarRelink correctamente según rol y isCalendarLinked', () => {
    const service = TestBed.inject(SessionStateService);

    // Caso 1: Calendario vinculado -> false
    service.setSession(mockSession);
    expect(service.needsCalendarRelink()).toBe(false);

    // Caso 2: Super_Admin con calendario desvinculado -> true
    service.patchSession({ user: { isCalendarLinked: false } });
    expect(service.needsCalendarRelink()).toBe(true);

    // Caso 3: Medico_Afiliado con calendario desvinculado -> true
    service.patchSession({ user: { rol: 'Medico_Afiliado', isCalendarLinked: false } });
    expect(service.needsCalendarRelink()).toBe(true);

    // Caso 4: Recepcionista con calendario desvinculado -> false (no maneja agenda médica personal)
    service.patchSession({ user: { rol: 'Recepcionista', isCalendarLinked: false } });
    expect(service.needsCalendarRelink()).toBe(false);
  });

  it('debe actualizar parcialmente con patchSession manteniendo el accessToken original', () => {
    const service = TestBed.inject(SessionStateService);
    service.setSession(mockSession);

    service.patchSession({
      user: { isCalendarLinked: false },
      workspace: { hasAffiliates: true },
    });

    expect(service.accessToken()).toBe('jwt-token-123');
    expect(service.currentUser()?.isCalendarLinked).toBe(false);
    expect(service.currentWorkspace()?.hasAffiliates).toBe(true);
  });
});
