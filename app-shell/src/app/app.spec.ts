import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideRouter, Router } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { authGuard, SessionStateService } from '@nx-boilerplate/data-access';
import { App, OAUTH_STATE_KEY, RELINK_DISMISSED_KEY } from './app';
import { ShellLayoutComponent } from './layout/shell-layout.component';

@Component({
  selector: 'app-test-login',
  template: '<main class="test-login-view">Login</main>',
})
class DummyLoginComponent {}

@Component({
  selector: 'app-test-dashboard',
  template: '<section class="test-dashboard-view">Dashboard</section>',
})
class DummyDashboardComponent {}

describe('App (Host Root Component)', () => {
  let component: App;
  let fixture: ComponentFixture<App>;
  let sessionState: SessionStateService;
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
        provideRouter([
          { path: 'login', component: DummyLoginComponent },
          {
            path: '',
            component: ShellLayoutComponent,
            canActivate: [authGuard],
            canActivateChild: [authGuard],
            children: [
              { path: '', redirectTo: 'dashboard', pathMatch: 'full' },
              { path: 'dashboard', component: DummyDashboardComponent },
            ],
          },
        ]),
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
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it('debe crearse correctamente', () => {
    expect(component).toBeTruthy();
  });

  it('NO debe renderizar mat-toolbar ni mat-sidenav-container en la ruta /login', async () => {
    await router.navigateByUrl('/login');
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.test-login-view')).not.toBeNull();
    expect(compiled.querySelector('mat-toolbar')).toBeNull();
    expect(compiled.querySelector('mat-sidenav-container')).toBeNull();
  });

  it('debe redirigir / hacia /login sin montar mat-toolbar ni mat-sidenav-container cuando no hay sesión', async () => {
    await router.navigateByUrl('/');
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(router.url).toBe('/login');
    expect(compiled.querySelector('.test-login-view')).not.toBeNull();
    expect(compiled.querySelector('mat-toolbar')).toBeNull();
    expect(compiled.querySelector('mat-sidenav-container')).toBeNull();
  });

  it('debe renderizar mat-toolbar y mat-sidenav-container en rutas autenticadas como /dashboard', async () => {
    sessionState.setSession(mockActiveSession);

    await router.navigateByUrl('/dashboard');
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.test-dashboard-view')).not.toBeNull();
    expect(compiled.querySelector('mat-toolbar')).not.toBeNull();
    expect(compiled.querySelector('mat-sidenav-container')).not.toBeNull();
  });

  it('debe reaccionar a sincronización Cross-Tab cuando sessionState.loggedOut$ emite externamente', () => {
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    sessionStorage.setItem(RELINK_DISMISSED_KEY, '1');
    sessionStorage.setItem(OAUTH_STATE_KEY, 'state-test');
    sessionState.setSession(mockActiveSession);

    Object.defineProperty(router, 'url', { value: '/dashboard', configurable: true });

    sessionState.clearSession();

    expect(sessionStorage.getItem(RELINK_DISMISSED_KEY)).toBeNull();
    expect(sessionStorage.getItem(OAUTH_STATE_KEY)).toBeNull();
    expect(navigateSpy).toHaveBeenCalledWith(['/login'], { replaceUrl: true });
  });
});
