import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideRouter, Router } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { SessionStateService } from '@nx-boilerplate/data-access';
import { App } from './app';

describe('App (Host Component)', () => {
  let component: App;
  let fixture: ComponentFixture<App>;
  let sessionState: SessionStateService;
  let router: Router;

  beforeEach(async () => {
    localStorage.clear();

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
    router = TestBed.inject(Router);
    fixture.detectChanges();
  });

  afterEach(() => {
    localStorage.clear();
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

  it('debe reflejar el estado de autenticación y cerrar sesión con logout()', () => {
    const navigateSpy = vi.spyOn(router, 'navigate');

    // Inicialmente no autenticado
    expect(component.isAuthenticated()).toBe(false);

    // Asignar sesión
    sessionState.setSession({
      accessToken: 'token-abc',
      user: {
        email: 'doctor@clinica.com',
        nombre_completo: 'Dr. Alejandro Botero',
        nombres: 'Alejandro',
        apellidos: 'Botero',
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
    });

    expect(component.isAuthenticated()).toBe(true);
    expect(component.currentUser()?.nombre_completo).toBe('Dr. Alejandro Botero');
    expect(component.currentWorkspace()?.nombre_consultorio).toBe('Clínica Botero');

    // Cerrar sesión
    component.logout();
    expect(component.isAuthenticated()).toBe(false);
    expect(sessionState.currentUser()).toBeNull();
    expect(navigateSpy).toHaveBeenCalledWith(['/login']);
  });

  it('debe detectar needsCalendarRelink cuando el calendario está desvinculado para un médico', () => {
    sessionState.setSession({
      accessToken: 'token-abc',
      user: {
        email: 'doctor@clinica.com',
        nombre_completo: 'Dr. Alejandro Botero',
        nombres: 'Alejandro',
        apellidos: 'Botero',
        consultorioId: 'consultorio-001',
        nombre_consultorio: 'Clínica Botero',
        rol: 'Super_Admin',
        customPermissions: [],
        isCalendarLinked: false,
        status: 'ACTIVE',
      },
      workspace: {
        consultorioId: 'consultorio-001',
        nombre_consultorio: 'Clínica Botero',
      },
    });

    expect(component.needsCalendarRelink()).toBe(true);
  });
});
