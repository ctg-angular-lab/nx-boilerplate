import { createParamDecorator, ExecutionContext } from '@nestjs/common';

/**
 * Función pura para extraer el consultorioId del contexto de ejecución:
 * 1. Objeto `request.user.consultorioId` (si existe por guard/middleware previo).
 * 2. Token JWT en header `Authorization: Bearer <token>`.
 * 3. Header HTTP `X-Consultorio-Id`.
 * 4. Fallback seguro a 'consultorio-default'.
 */
export function extractConsultorioFromContext(
  data: unknown,
  ctx: ExecutionContext
): string {
  const request = ctx.switchToHttp().getRequest();

  // 1. request.user
  if (request.user?.consultorioId) {
    return request.user.consultorioId;
  }

  // 2. Authorization: Bearer <token>
  const authHeader =
    request.headers?.['authorization'] || request.headers?.['Authorization'];
  if (
    authHeader &&
    typeof authHeader === 'string' &&
    authHeader.startsWith('Bearer ')
  ) {
    const token = authHeader.substring(7).trim();
    const parts = token.split('.');
    if (parts.length === 3) {
      try {
        let base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
        while (base64.length % 4) {
          base64 += '=';
        }
        const payload = JSON.parse(
          Buffer.from(base64, 'base64').toString('utf8')
        );
        if (payload.consultorioId && typeof payload.consultorioId === 'string') {
          return payload.consultorioId;
        }
      } catch {
        // Ignorar fallos de decodificación y continuar con fallbacks
      }
    }
  }

  // 3. Header X-Consultorio-Id
  const xConsultorio =
    request.headers?.['x-consultorio-id'] ||
    request.headers?.['X-Consultorio-Id'];
  if (xConsultorio && typeof xConsultorio === 'string') {
    return xConsultorio.trim();
  }

  // 4. Fallback
  return 'consultorio-default';
}

/**
 * Decorador para extraer de forma transparente el consultorioId
 */
export const CurrentConsultorio = createParamDecorator(
  extractConsultorioFromContext
);
