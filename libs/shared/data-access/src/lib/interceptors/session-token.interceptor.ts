import { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { takeUntil } from 'rxjs';
import { SessionStateService } from '../services/session-state.service';

/**
 * Interceptor funcional para la inyección automática del token de sesión,
 * identificador de consultorio multi-tenant (X-Consultorio-Id), y cancelación
 * automática de peticiones en vuelo ante el cierre de sesión (exceptuando /auth/logout).
 */
export const sessionTokenInterceptor: HttpInterceptorFn = (req, next) => {
  const sessionState = inject(SessionStateService);
  const token = sessionState.accessToken();
  const consultorioId = sessionState.consultorioId();

  let headers = req.headers;

  if (token && !headers.has('Authorization')) {
    headers = headers.set('Authorization', `Bearer ${token}`);
  }

  if (consultorioId && !headers.has('X-Consultorio-Id')) {
    headers = headers.set('X-Consultorio-Id', consultorioId);
  }

  const modifiedReq = req.clone({ headers });

  const isLogoutRequest = req.url.includes('/auth/logout');
  if (isLogoutRequest) {
    return next(modifiedReq);
  }

  return next(modifiedReq).pipe(takeUntil(sessionState.loggedOut$));
};
