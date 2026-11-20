import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router } from '@angular/router';
import { AuthOnboardingService } from './auth-onboarding.service';
import { GoogleOAuthService, SessionStateService } from '@nx-boilerplate/data-access';

describe('AuthOnboardingService', () => {
  let service: AuthOnboardingService;
  let oauthService: GoogleOAuthService;
  let httpTesting: HttpTestingController;
  let sessionState: SessionStateService;
  let router: Router;

  const mockRouter = {
    navigate: vi.fn(),
    navigateByUrl: vi.fn(),
  };

  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();

    TestBed.configureTestingModule({
      providers: [
        AuthOnboardingService,
        SessionStateService,
        GoogleOAuthService,
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: Router,
          useValue: mockRouter,
        },
      ],
    });

    service = TestBed.inject(AuthOnboardingService);
    oauthService = TestBed.inject(GoogleOAuthService);
    httpTesting = TestBed.inject(HttpTestingController);
    sessionState = TestBed.inject(SessionStateService);
    router = TestBed.inject(Router);
  });

  afterEach(() => {
    httpTesting.verify();
    sessionStorage.clear();
    localStorage.clear();
  });

  it('debe estar definido', () => {
    expect(service).toBeDefined();
    expect(service.flowStage()).toBe('WELCOME');
  });

  describe('initiateGoogleLogin', () => {
    it('debe generar y almacenar un state anti-CSRF en sessionStorage', () => {
      vi.spyOn(oauthService, 'navigate').mockImplementation(() => {});

      service.initiateGoogleLogin();

      const storedState = sessionStorage.getItem('oauth_state');
      expect(storedState).toBeTruthy();
      const parsed = JSON.parse(storedState!);
      expect(parsed.nonce).toBeTruthy();
      expect(parsed.purpose).toBe('login');
      expect(oauthService.navigate).toHaveBeenCalled();
    });
  });

  describe('exchangeGoogleCode', () => {
    it('debe abortar con error si el state no coincide (Protección CSRF)', () => {
      sessionStorage.setItem(
        'oauth_state',
        JSON.stringify({ nonce: 'state-seguro-123', purpose: 'login' })
      );

      service.exchangeGoogleCode('code-google', 'state-atacante-hacker');

      expect(service.errorMessage()).toContain('Error de seguridad');
      expect(service.flowStage()).toBe('WELCOME');
      expect(sessionStorage.getItem('oauth_state')).toBeNull();
    });

    it('debe iniciar sesión directa y navegar a /dashboard si el usuario ya está registrado', () => {
      sessionStorage.setItem(
        'oauth_state',
        JSON.stringify({ nonce: 'state-valido-abc', purpose: 'login' })
      );

      const mockSession = {
        accessToken: 'jwt-access-token',
        user: { email: 'doctor@clinica.com' } as never,
        workspace: { consultorioId: 'consultorio-001', nombre_consultorio: 'Sanitas' },
      };

      service.exchangeGoogleCode('code-google', 'state-valido-abc');

      expect(service.flowStage()).toBe('EXCHANGING_CODE');

      const req = httpTesting.expectOne('http://localhost:3000/api/auth/google/exchange');
      expect(req.request.method).toBe('POST');
      expect(req.request.body).toEqual({
        code: 'code-google',
        redirectUri: `${window.location.origin}/login`,
      });

      req.flush({
        isRegistered: true,
        session: mockSession,
      });

      expect(sessionState.isAuthenticated()).toBe(true);
      expect(sessionState.consultorioId()).toBe('consultorio-001');
      expect(router.navigate).toHaveBeenCalledWith(['/dashboard']);
    });

    it('debe pasar a ONBOARDING_FORM si el usuario es nuevo', () => {
      sessionStorage.setItem(
        'oauth_state',
        JSON.stringify({ nonce: 'state-nuevo-xyz', purpose: 'login' })
      );

      service.exchangeGoogleCode('code-google', 'state-nuevo-xyz');

      const req = httpTesting.expectOne('http://localhost:3000/api/auth/google/exchange');
      req.flush({
        isRegistered: false,
        onboardingToken: 'token-onboarding-123',
        prefill: { email: 'nuevo@clinica.com', nombres: 'Nuevo', apellidos: 'Doc' },
        invitation: { isInvited: false },
      });

      // Se disparan las cargas de catálogos
      const reqCats = httpTesting.expectOne('http://localhost:3000/api/categories');
      reqCats.flush([]);

      const reqCodes = httpTesting.expectOne('http://localhost:3000/api/area-codes');
      reqCodes.flush([]);

      expect(service.flowStage()).toBe('ONBOARDING_FORM');
      expect(service.onboardingToken()).toBe('token-onboarding-123');
      expect(service.prefill()?.email).toBe('nuevo@clinica.com');
      expect(service.invitation()?.isInvited).toBe(false);
    });
  });

  describe('completeRegistration', () => {
    it('debe enviar la petición de registro, guardar sesión y navegar a /dashboard', () => {
      // Simular que ya tiene el token de onboarding
      (service.onboardingToken as unknown as { set: (v: string) => void }).set('token-test-xyz');

      const formData = {
        cedula: '12345678',
        nombres: 'Dra. María',
        apellidos: 'García',
        celular: '3001234567',
        profesion: 'Médico Dermatólogo',
        horarioTrabajo: { diasLaborales: ['Lunes'], horaInicio: '08:00', horaFin: '17:00' },
      };

      service.completeRegistration(formData);

      expect(service.flowStage()).toBe('SUBMITTING');

      const req = httpTesting.expectOne('http://localhost:3000/api/auth/register');
      expect(req.request.method).toBe('POST');
      expect(req.request.body.onboardingToken).toBe('token-test-xyz');
      expect(req.request.body.cedula).toBe('12345678');

      const mockSession = {
        accessToken: 'jwt-new-session',
        user: { email: 'maria@clinica.com' } as never,
        workspace: { consultorioId: 'consultorio-002', nombre_consultorio: 'consultorio-002' },
      };

      req.flush(mockSession);

      expect(sessionState.isAuthenticated()).toBe(true);
      expect(router.navigate).toHaveBeenCalledWith(['/dashboard']);
    });
  });
});
