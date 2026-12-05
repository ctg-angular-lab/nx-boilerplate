import { Route } from '@angular/router';
import { loadRemote } from '@module-federation/enhanced/runtime';
import { authGuard } from '@nx-boilerplate/data-access';

export const appRoutes: Route[] = [
  {
    path: '',
    redirectTo: 'dashboard',
    pathMatch: 'full',
  },
  {
    path: 'agendador-citas',
    canActivate: [authGuard],
    loadChildren: () =>
      loadRemote<typeof import('agendador-citas/Routes')>(
        'agendador-citas/Routes'
      ).then((m) => m!.remoteRoutes),
  },
  {
    path: 'dashboard',
    canActivate: [authGuard],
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
    path: 'profesionales',
    canActivate: [authGuard],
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
    canActivate: [authGuard],
    loadChildren: () =>
      loadRemote<typeof import('procedimientos-medicos/Routes')>(
        'procedimientos-medicos/Routes'
      ).then((m) => m!.remoteRoutes),
  },
  {
    path: 'historial-pacientes',
    canActivate: [authGuard],
    loadChildren: () =>
      loadRemote<typeof import('historial-pacientes/Routes')>(
        'historial-pacientes/Routes'
      ).then((m) => m!.remoteRoutes),
  },
  {
    path: 'mfe-pacientes',
    redirectTo: 'historial-pacientes',
  },
];

