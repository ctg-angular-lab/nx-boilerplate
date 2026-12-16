import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterModule } from '@angular/router';
import { catchError, filter, finalize, of } from 'rxjs';
import { MatIconModule } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';
import { MatSidenavModule } from '@angular/material/sidenav';
import { MatToolbarModule } from '@angular/material/toolbar';
import { MatListModule } from '@angular/material/list';
import { MatDialog } from '@angular/material/dialog';
import { ApiClientService, CalendarLinkService, SessionStateService } from '@nx-boilerplate/data-access';
import {
  BreadcrumbItem,
  BreadcrumbsComponent,
  ConfirmationModalComponent,
  ConfirmationModalData,
} from '@nx-boilerplate/layouts';

export const RELINK_DISMISSED_KEY = 'calendar_relink_dismissed';
export const OAUTH_STATE_KEY = 'oauth_state';

interface MfeRoute {
  path: string;
  label: string;
  icon: string;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CommonModule,
    RouterModule,
    MatSidenavModule,
    MatToolbarModule,
    MatButtonModule,
    MatIconModule,
    MatListModule,
    BreadcrumbsComponent,
  ],
  selector: 'app-shell-layout',
  templateUrl: './shell-layout.component.html',
  styleUrls: ['./shell-layout.component.scss'],
})
export class ShellLayoutComponent {
  private readonly router = inject(Router);
  private readonly sessionState = inject(SessionStateService);
  private readonly apiClient = inject(ApiClientService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly dialog = inject(MatDialog);
  private readonly calendarLink = inject(CalendarLinkService);
  private relinkPromptShown = false;

  readonly isSidenavOpen = signal<boolean>(false);
  readonly isLoggingOut = signal<boolean>(false);
  readonly #routeBreadcrumbs = signal<readonly BreadcrumbItem[]>([]);

  readonly currentUser = this.sessionState.currentUser;
  readonly currentWorkspace = this.sessionState.currentWorkspace;
  readonly isAuthenticated = this.sessionState.isAuthenticated;
  readonly needsCalendarRelink = this.sessionState.needsCalendarRelink;

  readonly breadcrumbs = computed<readonly BreadcrumbItem[]>(() => {
    const clinicName =
      this.currentWorkspace()?.nombre_consultorio?.trim() || 'Dras Botero';
    const rootCrumb: BreadcrumbItem = {
      label: clinicName,
      route: '/dashboard',
    };
    return [rootCrumb, ...this.#routeBreadcrumbs()];
  });

  readonly mfeRoutes = signal<MfeRoute[]>([
    { path: '/dashboard', label: 'Dashboard', icon: 'dashboard' },
    { path: '/agendador-citas', label: 'Agendar Cita', icon: 'calendar_add_on' },
    { path: '/profesionales', label: 'Profesionales', icon: 'badge' },
    { path: '/procedimientos-medicos', label: 'Procedimientos Médicos', icon: 'medical_services' },
    { path: '/historial-pacientes', label: 'Historial de Pacientes', icon: 'clinical_notes' },
  ]);

  constructor() {
    // Refresco del estado de calendario al iniciar y al volver a la pestaña (detecta revocaciones)
    if (this.isAuthenticated()) {
      this.refreshCalendarState();
    }
    if (typeof document !== 'undefined') {
      const onVisibilityChange = () => {
        if (document.visibilityState === 'visible' && this.isAuthenticated()) {
          this.refreshCalendarState();
        }
      };
      document.addEventListener('visibilitychange', onVisibilityChange);
      this.destroyRef.onDestroy(() => {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      });
    }

    // Modal de re-vinculación: una vez por sesión de navegador mientras siga desvinculado
    effect(() => {
      if (
        this.needsCalendarRelink() &&
        !this.relinkPromptShown &&
        !this.router.url.startsWith('/login') &&
        sessionStorage.getItem(RELINK_DISMISSED_KEY) !== '1'
      ) {
        this.relinkPromptShown = true;
        this.openRelinkDialog();
      }
    });

    this.#routeBreadcrumbs.set(this.extractRouteBreadcrumbs());

    this.router.events
      .pipe(
        filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(() => {
        this.closeSidenav();
        this.#routeBreadcrumbs.set(this.extractRouteBreadcrumbs());
      });
  }

  private extractRouteBreadcrumbs(): readonly BreadcrumbItem[] {
    const crumbs: BreadcrumbItem[] = [];
    let current = this.router.routerState?.snapshot?.root ?? null;
    let accumulatedUrl = '';

    while (current) {
      const primaryChild = current.children.find((child) => child.outlet === 'primary');
      if (!primaryChild) {
        break;
      }

      const segments = primaryChild.url.map((s) => s.path).filter(Boolean);
      if (segments.length > 0) {
        accumulatedUrl += `/${segments.join('/')}`;
      }

      const label = primaryChild.data?.['breadcrumb'];
      if (typeof label === 'string' && label.trim()) {
        const normalized = label.trim();
        if (crumbs[crumbs.length - 1]?.label !== normalized) {
          crumbs.push({
            label: normalized,
            route: accumulatedUrl || undefined,
          });
        }
      }

      current = primaryChild;
    }

    return crumbs;
  }

  toggleSidenav(): void {
    this.isSidenavOpen.update((currentState) => !currentState);
  }

  closeSidenav(): void {
    this.isSidenavOpen.set(false);
  }

  /** Acción del chip persistente de la barra superior */
  relinkCalendar(): void {
    this.calendarLink.startRelink(this.router.url);
  }

  private refreshCalendarState(): void {
    this.calendarLink.refreshSession().subscribe({
      error: () => {
        // Silencioso: se conserva el estado local de la sesión
      },
    });
  }

  private openRelinkDialog(): void {
    const data: ConfirmationModalData<'relink' | 'later'> = {
      title: 'Vincula tu Google Calendar',
      text: 'Tu conexión con Google Calendar ha expirado o fue revocada. Vincula tu calendario nuevamente para sincronizar tus citas.',
      actions: [
        { label: 'Más tarde', color: 'default', value: 'later' },
        { label: 'Vincular Calendario', color: 'primary', icon: 'event_available', value: 'relink' },
      ],
    };
    this.dialog
      .open(ConfirmationModalComponent, { data, disableClose: true })
      .afterClosed()
      .subscribe((result: 'relink' | 'later' | undefined) => {
        if (result === 'relink') {
          this.relinkCalendar();
        } else {
          sessionStorage.setItem(RELINK_DISMISSED_KEY, '1');
        }
      });
  }

  logout(): void {
    if (this.isLoggingOut()) {
      return;
    }
    this.isLoggingOut.set(true);

    // 1. Llamar PRIMERO a POST /api/auth/logout mientras sessionTokenInterceptor aún tiene el Bearer token
    this.apiClient
      .post('/api/auth/logout', {})
      .pipe(
        catchError(() => of(null)),
        finalize(() => {
          // 2. Limpiar claves transitorias de sessionStorage
          try {
            sessionStorage.removeItem(RELINK_DISMISSED_KEY);
            sessionStorage.removeItem(OAUTH_STATE_KEY);
          } catch {
            // Entorno sin acceso a sessionStorage
          }
          // 3. Limpiar sesión local (dispara loggedOut$ y limpia localStorage)
          this.sessionState.clearSession();
          this.isLoggingOut.set(false);
          // 4. Redirigir reemplazando el historial para bloquear el botón Atrás
          this.router.navigate(['/login'], { replaceUrl: true });
        })
      )
      .subscribe();
  }
}
