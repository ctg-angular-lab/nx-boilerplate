import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { SessionStateService } from '../services/session-state.service';

/**
 * Guard funcional canónico para la protección de rutas en Angular 21+.
 * Permite el acceso únicamente a usuarios con sesión activa (token válido en memoria).
 * Redirige a /login mediante un UrlTree ante accesos no autorizados.
 */
export const authGuard: CanActivateFn = () => {
  const sessionState = inject(SessionStateService);
  const router = inject(Router);

  if (sessionState.isAuthenticated()) {
    return true;
  }

  return router.createUrlTree(['/login']);
};
