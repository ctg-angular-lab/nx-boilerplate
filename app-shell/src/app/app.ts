import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterModule } from '@angular/router';
import { filter } from 'rxjs';
import { MatIconModule, MAT_ICON_DEFAULT_OPTIONS } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';
import { MatSidenavModule } from '@angular/material/sidenav';
import { MatToolbarModule } from '@angular/material/toolbar';
import { MatListModule } from '@angular/material/list';
import { SessionStateService } from '@nx-boilerplate/data-access';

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
  ],
  providers: [
    {
      provide: MAT_ICON_DEFAULT_OPTIONS,
      useValue: { fontSet: 'material-symbols-outlined' },
    },
  ],
  selector: 'app-root',
  templateUrl: './app.html',
  styleUrls: ['./app.scss'],
})
export class App {
  private readonly router = inject(Router);
  private readonly sessionState = inject(SessionStateService);

  readonly isSidenavOpen = signal<boolean>(false);

  readonly currentUser = this.sessionState.currentUser;
  readonly currentWorkspace = this.sessionState.currentWorkspace;
  readonly isAuthenticated = this.sessionState.isAuthenticated;

  readonly mfeRoutes = signal<MfeRoute[]>([
    { path: '/dashboard', label: 'Dashboard', icon: 'dashboard' },
    { path: '/agendador-citas', label: 'Agendar Cita', icon: 'calendar_add_on' },
    { path: '/profesionales', label: 'Profesionales', icon: 'badge' },
    { path: '/procedimientos-medicos', label: 'Procedimientos Médicos', icon: 'medical_services' },
    { path: '/historial-pacientes', label: 'Historial de Pacientes', icon: 'clinical_notes' },
  ]);

  constructor() {
    this.router.events
      .pipe(
        filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        takeUntilDestroyed()
      )
      .subscribe(() => {
        this.closeSidenav();
      });
  }

  toggleSidenav(): void {
    this.isSidenavOpen.update((currentState) => !currentState);
  }

  closeSidenav(): void {
    this.isSidenavOpen.set(false);
  }

  logout(): void {
    this.sessionState.clearSession();
    this.router.navigate(['/login']);
  }
}
