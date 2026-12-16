import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideRouter, Router } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { of, throwError } from 'rxjs';
import { ApiClientService, SessionStateService } from '@nx-boilerplate/data-access';
import {
  OAUTH_STATE_KEY,
  RELINK_DISMISSED_KEY,
  ShellLayoutComponent,
} from './shell-layout.component';

@Component({ template: '', standalone: true })
class DummyMfeComponent {}

describe('ShellLayoutComponent (Portal Layout)', () => {
  let component: ShellLayoutComponent;
  let fixture: ComponentFixture<ShellLayoutComponent>;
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
      imports: [ShellLayoutComponent],
      providers: [
        provideNoopAnimations(),
        provideRouter([
          {
            path: 'dashboard',
            component: DummyMfeComponent,
            data: { breadcrumb: 'Dashboard' },
          },
          {
            path: 'agendador-citas',
            component: DummyMfeComponent,
            data: { breadcrumb: 'Agendador de Citas' },
          },
        ]),
        provideHttpClient(),
        provideHttpClientTesting(),
        SessionStateService,
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(ShellLayoutComponent);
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

  it('debe crearse y renderizar mat-sidenav-container y mat-toolbar', () => {
    expect(component).toBeTruthy();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('mat-sidenav-container')).not.toBeNull();
    expect(compiled.querySelector('mat-toolbar')).not.toBeNull();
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

    vi.spyOn(apiClient, 'post').mockImplementation((url) => {
      if (url === '/api/auth/logout') {
        wasAuthenticatedDuringApiCall = sessionState.isAuthenticated();
        return of({ success: true } as any);
      }
      return of({} as any);
    });

    sessionStorage.setItem(RELINK_DISMISSED_KEY, '1');
    sessionStorage.setItem(OAUTH_STATE_KEY, 'state-test');

    expect(component.isAuthenticated()).toBe(false);

    sessionState.setSession(mockActiveSession);
    expect(component.isAuthenticated()).toBe(true);
    expect(component.currentUser()?.nombre_completo).toBe('Dr. Alejandro Botero');

    component.logout();

    expect(wasAuthenticatedDuringApiCall).toBe(true);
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

    expect(component.isAuthenticated()).toBe(false);
    expect(sessionState.currentUser()).toBeNull();
    expect(sessionStorage.getItem(RELINK_DISMISSED_KEY)).toBeNull();
    expect(sessionStorage.getItem(OAUTH_STATE_KEY)).toBeNull();
    expect(navigateSpy).toHaveBeenCalledWith(['/login'], { replaceUrl: true });
    expect(component.isLoggingOut()).toBe(false);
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

  it('debe renderizar lib-breadcrumbs con nombre_consultorio enlazado a /dashboard y actualizar el módulo al navegar', async () => {
    sessionState.setSession(mockActiveSession);
    await router.navigateByUrl('/dashboard');
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.textContent).not.toContain('Panel de Control Principal');

    const rootLink = compiled.querySelector('lib-breadcrumbs a.breadcrumbs__link') as HTMLAnchorElement;
    expect(rootLink).not.toBeNull();
    expect(rootLink.textContent?.trim()).toBe('Clínica Botero');
    expect(rootLink.getAttribute('href')).toBe('/dashboard');
    expect(compiled.querySelector('lib-breadcrumbs .breadcrumbs__current')?.textContent?.trim()).toBe(
      'Dashboard'
    );
    expect(compiled.querySelector('lib-breadcrumbs .breadcrumbs__separator')?.textContent?.trim()).toBe(
      'chevron_right'
    );

    await router.navigateByUrl('/agendador-citas');
    fixture.detectChanges();

    expect(compiled.querySelector('lib-breadcrumbs .breadcrumbs__current')?.textContent?.trim()).toBe(
      'Agendador de Citas'
    );
  });
});
