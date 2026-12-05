import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideRouter, Router } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { of, throwError } from 'rxjs';
import { ApiClientService, SessionStateService } from '@nx-boilerplate/data-access';
import { App, OAUTH_STATE_KEY, RELINK_DISMISSED_KEY } from './app';

describe('App (Host Component)', () => {
  let component: App;
  let fixture: ComponentFixture<App>;
  let sessionState: SessionStateService;
  let apiClient: ApiClientService;
  let router: Router;

  const mockActiveSession = {
    accessToken: 'token-abc',
    user: {
      email: 'doctor@clinica.com',
      nombre_completo: 'Dr. Alejandro Botero',
      nombres: 'Alejandro',
      apellidos: 'Botero',
      consultorioId: 'consultorio-001',
      nombre_consultorio: 'Clínica Botero',
      rol: 'Super_Admin' as const,
      customPermissions: [],
      isCalendarLinked: true,
      status: 'ACTIVE' as const,
    },
    workspace: {
      consultorioId: 'consultorio-001',
      nombre_consultorio: 'Clínica Botero',
    },
  };

  beforeEach(async () => {
    localStorage.clear();
    sessionStorage.clear();

    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideNoopAnimations(),
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        SessionStateService,
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(App);
    component = fixture.componentInstance;
    sessionState = TestBed.inject(SessionStateService);
    apiClient = TestBed.inject(ApiClientService);
    router = TestBed.inject(Router);
    fixture.detectChanges();
  });

  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it('debe crearse correctamente', () => {
    expect(component).toBeTruthy();
  });

  it('debe contener las 5 rutas federadas en mfeRoutes, incluyendo dashboard e historial-pacientes', () => {
    const routes = component.mfeRoutes();
    expect(routes.length).toBe(5);
    expect(routes.some((r) => r.path === '/dashboard')).toBe(true);
    expect(routes.some((r) => r.path === '/historial-pacientes')).toBe(true);
    expect(routes.some((r) => r.path === '/agendador-citas')).toBe(true);
    expect(routes.some((r) => r.path === '/profesionales')).toBe(true);
    expect(routes.some((r) => r.path === '/procedimientos-medicos')).toBe(true);
  });

  it('debe alternar y cerrar el estado del sidenav', () => {
    expect(component.isSidenavOpen()).toBe(false);

    component.toggleSidenav();
    expect(component.isSidenavOpen()).toBe(true);

    component.closeSidenav();
    expect(component.isSidenavOpen()).toBe(false);
  });

  it('debe reflejar el estado de autenticación y ejecutar logout() con orden seguro', () => {
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    let wasAuthenticatedDuringApiCall = false;

    // Espiar apiClient.post para comprobar que cuando se invoca /api/auth/logout la sesión aún sigue activa
    vi.spyOn(apiClient, 'post').mockImplementation((url) => {
      if (url === '/api/auth/logout') {
        wasAuthenticatedDuringApiCall = sessionState.isAuthenticated();
        return of({ success: true } as any);
      }
      return of({} as any);
    });

    sessionStorage.setItem(RELINK_DISMISSED_KEY, '1');
    sessionStorage.setItem(OAUTH_STATE_KEY, 'state-test');

    // Inicialmente no autenticado
    expect(component.isAuthenticated()).toBe(false);

    // Asignar sesión
    sessionState.setSession(mockActiveSession);
    expect(component.isAuthenticated()).toBe(true);
    expect(component.currentUser()?.nombre_completo).toBe('Dr. Alejandro Botero');

    // Ejecutar logout
    component.logout();

    // 1. Verificación del orden estricto: la API fue llamada ANTES de que clearSession() borrara el token
    expect(wasAuthenticatedDuringApiCall).toBe(true);

    // 2. Verificación de limpieza y redirección
    expect(component.isAuthenticated()).toBe(false);
    expect(sessionState.currentUser()).toBeNull();
    expect(sessionStorage.getItem(RELINK_DISMISSED_KEY)).toBeNull();
    expect(sessionStorage.getItem(OAUTH_STATE_KEY)).toBeNull();
    expect(navigateSpy).toHaveBeenCalledWith(['/login'], { replaceUrl: true });
    expect(component.isLoggingOut()).toBe(false);
  });

  it('debe ser resiliente con finalize() y limpiar sesión aunque POST /api/auth/logout falle con error de red', () => {
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    vi.spyOn(apiClient, 'post').mockReturnValue(
      throwError(() => new Error('Error de conexión con Redis/Gateway'))
    );

    sessionStorage.setItem(RELINK_DISMISSED_KEY, '1');
    sessionStorage.setItem(OAUTH_STATE_KEY, 'state-test');
    sessionState.setSession(mockActiveSession);

    expect(component.isAuthenticated()).toBe(true);

    component.logout();

    // A pesar del error de red, finalize() debió ejecutar la limpieza completa
    expect(component.isAuthenticated()).toBe(false);
    expect(sessionState.currentUser()).toBeNull();
    expect(sessionStorage.getItem(RELINK_DISMISSED_KEY)).toBeNull();
    expect(sessionStorage.getItem(OAUTH_STATE_KEY)).toBeNull();
    expect(navigateSpy).toHaveBeenCalledWith(['/login'], { replaceUrl: true });
    expect(component.isLoggingOut()).toBe(false);
  });

  it('debe reaccionar a sincronización Cross-Tab cuando sessionState.loggedOut$ emite externamente', () => {
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    sessionStorage.setItem(RELINK_DISMISSED_KEY, '1');
    sessionStorage.setItem(OAUTH_STATE_KEY, 'state-test');
    sessionState.setSession(mockActiveSession);

    Object.defineProperty(router, 'url', { value: '/dashboard', configurable: true });

    // Simula logout disparado externamente (otra pestaña)
    sessionState.clearSession();

    expect(sessionStorage.getItem(RELINK_DISMISSED_KEY)).toBeNull();
    expect(sessionStorage.getItem(OAUTH_STATE_KEY)).toBeNull();
    expect(navigateSpy).toHaveBeenCalledWith(['/login'], { replaceUrl: true });
  });

  it('debe detectar needsCalendarRelink cuando el calendario está desvinculado para un médico', () => {
    sessionState.setSession({
      ...mockActiveSession,
      user: {
        ...mockActiveSession.user,
        isCalendarLinked: false,
      },
    });

    expect(component.needsCalendarRelink()).toBe(true);
  });
});
