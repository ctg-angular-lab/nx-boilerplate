import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';
import { SessionStateService } from '../services/session-state.service';

/**
 * Interceptor funcional para la captura centralizada de errores HTTP 401 (Unauthorized).
 * Ante una sesión expirada o revocada en servidor, purga el estado de sesión local
 * y reconduce al usuario hacia la pantalla de autenticación (/login).
 */
export const authErrorInterceptor: HttpInterceptorFn = (req, next) => {
  const sessionState = inject(SessionStateService);
  const router = inject(Router);

  return next(req).pipe(
    catchError((error: unknown) => {
      if (error instanceof HttpErrorResponse && error.status === 401) {
        const isAuthEndpoint =
          req.url.includes('/auth/login') || req.url.includes('/auth/logout');

        if (!isAuthEndpoint && sessionState.isAuthenticated()) {
          try {
            sessionStorage.removeItem('calendar_relink_dismissed');
            sessionStorage.removeItem('oauth_state');
          } catch {
            // Manejo seguro ante entornos con almacenamiento restringido
          }

          sessionState.clearSession();

          if (!router.url.startsWith('/login')) {
            router.navigate(['/login'], { replaceUrl: true });
          }
        }
      }

      return throwError(() => error);
    })
  );
};
