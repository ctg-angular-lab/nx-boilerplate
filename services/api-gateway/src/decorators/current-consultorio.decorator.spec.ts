import { describe, it, expect } from 'vitest';
import { ExecutionContext } from '@nestjs/common';
import { extractConsultorioFromContext } from './current-consultorio.decorator';

describe('CurrentConsultorio Decorator & Extraction', () => {
  const createMockContext = (request: Record<string, unknown>): ExecutionContext =>
    ({
      switchToHttp: () => ({
        getRequest: () => request,
      }),
    } as unknown as ExecutionContext);

  it('debe extraer consultorioId desde request.user si existe', () => {
    const mockCtx = createMockContext({
      user: { consultorioId: 'consultorio-100' },
      headers: {},
    });

    const result = extractConsultorioFromContext(null, mockCtx);
    expect(result).toBe('consultorio-100');
  });

  it('debe extraer consultorioId desde un token JWT en Authorization: Bearer', () => {
    const payload = { consultorioId: 'consultorio-042', sub: 'doc@test.com' };
    const base64Payload = Buffer.from(JSON.stringify(payload)).toString('base64');
    const dummyJwt = `header.${base64Payload}.signature`;

    const mockCtx = createMockContext({
      headers: {
        authorization: `Bearer ${dummyJwt}`,
      },
    });

    const result = extractConsultorioFromContext(null, mockCtx);
    expect(result).toBe('consultorio-042');
  });

  it('debe extraer consultorioId desde el header X-Consultorio-Id', () => {
    const mockCtx = createMockContext({
      headers: {
        'x-consultorio-id': 'consultorio-999',
      },
    });

    const result = extractConsultorioFromContext(null, mockCtx);
    expect(result).toBe('consultorio-999');
  });

  it('debe usar "consultorio-default" como fallback si no se proporciona ningún dato', () => {
    const mockCtx = createMockContext({
      headers: {},
    });

    const result = extractConsultorioFromContext(null, mockCtx);
    expect(result).toBe('consultorio-default');
  });
});
