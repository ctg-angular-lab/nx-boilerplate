import { describe, it, expect, beforeEach } from 'vitest';
import { UnauthorizedException } from '@nestjs/common';
import { JwtService } from './jwt.service';

describe('JwtService', () => {
  let jwtService: JwtService;

  beforeEach(() => {
    jwtService = new JwtService();
  });

  it('debe firmar y verificar un token válido', () => {
    const payload = {
      sub: 'doctor@clinica.com',
      consultorioId: 'consultorio-001',
      rol: 'Super_Admin',
    };

    const token = jwtService.sign(payload);
    expect(token).toBeDefined();
    expect(token.split('.')).toHaveLength(3);

    const verified = jwtService.verify<typeof payload>(token);
    expect(verified.sub).toBe('doctor@clinica.com');
    expect(verified.consultorioId).toBe('consultorio-001');
    expect(verified.rol).toBe('Super_Admin');
  });

  it('debe lanzar UnauthorizedException si el token ha expirado', () => {
    const payload = { user: 'test' };
    // Token que expiró hace 10 segundos
    const token = jwtService.sign(payload, { expiresInSeconds: -10 });

    expect(() => jwtService.verify(token)).toThrow(UnauthorizedException);
  });

  it('debe lanzar UnauthorizedException si la firma es alterada', () => {
    const payload = { user: 'legit' };
    const token = jwtService.sign(payload);
    const parts = token.split('.');
    // Manipular el payload alterando la firma
    const tamperedToken = `${parts[0]}.${parts[1]}.badsignature12345`;

    expect(() => jwtService.verify(tamperedToken)).toThrow(UnauthorizedException);
  });

  it('debe lanzar UnauthorizedException si el formato es inválido', () => {
    expect(() => jwtService.verify('invalid-token')).toThrow(UnauthorizedException);
    expect(() => jwtService.verify('')).toThrow(UnauthorizedException);
  });
});
