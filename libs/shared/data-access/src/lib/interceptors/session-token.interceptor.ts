import { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { SessionStateService } from '../services/session-state.service';

/**
 * Interceptor funcional para la inyección automática del token de sesión
 * y del identificador de consultorio multi-tenant (X-Consultorio-Id).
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
  return next(modifiedReq);
};
