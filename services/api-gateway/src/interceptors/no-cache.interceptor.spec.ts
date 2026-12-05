import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ExecutionContext, CallHandler } from '@nestjs/common';
import { of } from 'rxjs';
import { NoCacheInterceptor } from './no-cache.interceptor';

describe('NoCacheInterceptor', () => {
  let interceptor: NoCacheInterceptor;
  let mockResponse: { setHeader: ReturnType<typeof vi.fn> };
  let mockContext: ExecutionContext;
  let mockCallHandler: CallHandler;

  beforeEach(() => {
    interceptor = new NoCacheInterceptor();
    mockResponse = {
      setHeader: vi.fn(),
    };
    mockContext = {
      switchToHttp: vi.fn().mockReturnValue({
        getResponse: vi.fn().mockReturnValue(mockResponse),
      }),
    } as unknown as ExecutionContext;

    mockCallHandler = {
      handle: vi.fn().mockReturnValue(of({ success: true })),
    };
  });

  it('debe estar definido', () => {
    expect(interceptor).toBeDefined();
  });

  it('debe inyectar las 4 cabeceras anti-caché en la respuesta HTTP', () => {
    interceptor.intercept(mockContext, mockCallHandler);

    expect(mockResponse.setHeader).toHaveBeenCalledWith(
      'Cache-Control',
      'no-store, no-cache, must-revalidate, proxy-revalidate'
    );
    expect(mockResponse.setHeader).toHaveBeenCalledWith('Pragma', 'no-cache');
    expect(mockResponse.setHeader).toHaveBeenCalledWith('Expires', '0');
    expect(mockResponse.setHeader).toHaveBeenCalledWith(
      'Surrogate-Control',
      'no-store'
    );
    expect(mockCallHandler.handle).toHaveBeenCalled();
  });
});
