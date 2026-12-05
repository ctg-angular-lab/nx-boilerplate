import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { JwtAuthGuard } from './jwt-auth.guard';
import { JwtService } from '../services/jwt.service';
import { TokenBlacklistService } from '../services/token-blacklist.service';

describe('JwtAuthGuard', () => {
  let guard: JwtAuthGuard;
  let mockJwtService: { verify: ReturnType<typeof vi.fn> };
  let mockTokenBlacklistService: { isTokenRevoked: ReturnType<typeof vi.fn> };
  let mockRequest: { headers: Record<string, string>; user?: unknown };
  let mockContext: ExecutionContext;

  beforeEach(() => {
    mockJwtService = {
      verify: vi.fn(),
    };
    mockTokenBlacklistService = {
      isTokenRevoked: vi.fn().mockResolvedValue(false),
    };
    guard = new JwtAuthGuard(
      mockJwtService as unknown as JwtService,
      mockTokenBlacklistService as unknown as TokenBlacklistService
    );

    mockRequest = {
      headers: {},
    };

    mockContext = {
      switchToHttp: vi.fn().mockReturnValue({
        getRequest: vi.fn().mockReturnValue(mockRequest),
      }),
    } as unknown as ExecutionContext;
  });

  it('debe estar definido', () => {
    expect(guard).toBeDefined();
  });

  it('debe lanzar UnauthorizedException si no se envía la cabecera Authorization', async () => {
    await expect(guard.canActivate(mockContext)).rejects.toThrow(
      new UnauthorizedException('Token de sesión requerido')
    );
  });

  it('debe lanzar UnauthorizedException si el formato no es Bearer <token>', async () => {
    mockRequest.headers['authorization'] = 'Basic 12345';
    await expect(guard.canActivate(mockContext)).rejects.toThrow(
      new UnauthorizedException('Token de sesión requerido')
    );
  });

  it('debe lanzar UnauthorizedException si JwtService detecta token inválido o expirado', async () => {
    mockRequest.headers['authorization'] = 'Bearer token-expirado';
    mockJwtService.verify.mockImplementation(() => {
      throw new UnauthorizedException('El token ha expirado');
    });

    await expect(guard.canActivate(mockContext)).rejects.toThrow(
      UnauthorizedException
    );
  });

  it('debe lanzar UnauthorizedException si el token está en la lista negra de Redis', async () => {
    mockRequest.headers['authorization'] = 'Bearer token-revocado';
    mockJwtService.verify.mockReturnValue({
      sub: 'doctor@clinica.com',
      email: 'doctor@clinica.com',
      consultorioId: 'consultorio-001',
    });
    mockTokenBlacklistService.isTokenRevoked.mockResolvedValue(true);

    await expect(guard.canActivate(mockContext)).rejects.toThrow(
      new UnauthorizedException('La sesión ha sido cerrada')
    );
    expect(mockTokenBlacklistService.isTokenRevoked).toHaveBeenCalledWith(
      'token-revocado'
    );
  });

  it('debe retornar true y poblar request.user con el payload verificado si el token es válido', async () => {
    mockRequest.headers['authorization'] = 'Bearer token-valido';
    const payload = {
      sub: 'doctor@clinica.com',
      email: 'doctor@clinica.com',
      cedula: '12345678',
      consultorioId: 'consultorio-001',
      rol: 'Super_Admin',
    };
    mockJwtService.verify.mockReturnValue(payload);
    mockTokenBlacklistService.isTokenRevoked.mockResolvedValue(false);

    const result = await guard.canActivate(mockContext);

    expect(result).toBe(true);
    expect(mockRequest.user).toEqual(payload);
    expect(mockTokenBlacklistService.isTokenRevoked).toHaveBeenCalledWith(
      'token-valido'
    );
  });
});
