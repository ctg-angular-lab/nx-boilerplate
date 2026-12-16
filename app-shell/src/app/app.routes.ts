import { Route } from '@angular/router';
import { loadRemote } from '@module-federation/enhanced/runtime';
import { authGuard } from '@nx-boilerplate/data-access';
import { ShellLayoutComponent } from './layout/shell-layout.component';

export const appRoutes: Route[] = [
  {
    path: 'login',
    loadChildren: () =>
      loadRemote<typeof import('Login/Routes')>('Login/Routes').then(
        (m) => m!.remoteRoutes,
      ),
  },
  {
    path: 'Login',
    redirectTo: 'login',
  },
  {
    path: '',
    component: ShellLayoutComponent,
    canActivate: [authGuard],
    canActivateChild: [authGuard],
    children: [
      {
        path: '',
        redirectTo: 'dashboard',
        pathMatch: 'full',
      },
      {
        path: 'agendador-citas',
        data: { breadcrumb: 'Agendador de Citas' },
        loadChildren: () =>
          loadRemote<typeof import('agendador-citas/Routes')>(
            'agendador-citas/Routes'
          ).then((m) => m!.remoteRoutes),
      },
      {
        path: 'dashboard',
        data: { breadcrumb: 'Dashboard' },
        loadChildren: () =>
          loadRemote<typeof import('dashboard/Routes')>(
            'dashboard/Routes'
          ).then((m) => m!.remoteRoutes),
      },
      {
        path: 'Dashboard',
        redirectTo: 'dashboard',
      },
      {
        path: 'profesionales',
        data: { breadcrumb: 'Profesionales' },
        loadChildren: () =>
          loadRemote<typeof import('lista-profesionales/Routes')>(
            'lista-profesionales/Routes'
          ).then((m) => m!.remoteRoutes),
      },
      {
        path: 'lista-profesionales',
        redirectTo: 'profesionales',
      },
      {
        path: 'procedimientos-medicos',
        data: { breadcrumb: 'Procedimientos Médicos' },
        loadChildren: () =>
          loadRemote<typeof import('procedimientos-medicos/Routes')>(
            'procedimientos-medicos/Routes'
          ).then((m) => m!.remoteRoutes),
      },
      {
        path: 'historial-pacientes',
        data: { breadcrumb: 'Historial de Pacientes' },
        loadChildren: () =>
          loadRemote<typeof import('historial-pacientes/Routes')>(
            'historial-pacientes/Routes'
          ).then((m) => m!.remoteRoutes),
      },
      {
        path: 'mfe-pacientes',
        redirectTo: 'historial-pacientes',
      },
    ],
  },
];
