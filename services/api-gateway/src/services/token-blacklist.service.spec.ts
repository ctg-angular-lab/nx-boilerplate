import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as crypto from 'crypto';
import { TokenBlacklistService } from './token-blacklist.service';

describe('TokenBlacklistService', () => {
  let service: TokenBlacklistService;
  let mockRedisClient: {
    set: ReturnType<typeof vi.fn>;
    exists: ReturnType<typeof vi.fn>;
    quit: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    mockRedisClient = {
      set: vi.fn().mockResolvedValue('OK'),
      exists: vi.fn().mockResolvedValue(0),
      quit: vi.fn().mockResolvedValue('OK'),
    };
    service = new TokenBlacklistService(mockRedisClient as never);
  });

  it('debe estar definido', () => {
    expect(service).toBeDefined();
  });

  describe('revokeToken', () => {
    it('debe calcular el hash SHA-256 del token y guardarlo con clave auth:blacklist:<hash> y TTL en Redis', async () => {
      const token = 'sample-jwt-token-xyz';
      const expectedHash = crypto.createHash('sha256').update(token).digest('hex');

      await service.revokeToken(token, 3600);

      expect(mockRedisClient.set).toHaveBeenCalledWith(
        `auth:blacklist:${expectedHash}`,
        '1',
        'EX',
        3600
      );
    });

    it('no debe llamar a Redis si ttlSeconds es menor o igual a 0', async () => {
      await service.revokeToken('token-expirado', 0);
      await service.revokeToken('token-expirado', -10);

      expect(mockRedisClient.set).not.toHaveBeenCalled();
    });
  });

  describe('isTokenRevoked', () => {
    it('debe retornar true si la clave existe en Redis (exists === 1)', async () => {
      mockRedisClient.exists.mockResolvedValue(1);

      const result = await service.isTokenRevoked('token-revocado');

      expect(result).toBe(true);
      expect(mockRedisClient.exists).toHaveBeenCalled();
    });

    it('debe retornar false si la clave no existe en Redis (exists === 0)', async () => {
      mockRedisClient.exists.mockResolvedValue(0);

      const result = await service.isTokenRevoked('token-valido');

      expect(result).toBe(false);
    });

    it('debe manejar errores de Redis retornando false de forma resiliente', async () => {
      mockRedisClient.exists.mockRejectedValue(new Error('Redis timeout'));

      const result = await service.isTokenRevoked('token-cualquiera');

      expect(result).toBe(false);
    });
  });
});
