import { Injectable, Logger, OnModuleDestroy, Optional } from '@nestjs/common';
import * as crypto from 'crypto';
import Redis from 'ioredis';

@Injectable()
export class TokenBlacklistService implements OnModuleDestroy {
  private readonly logger = new Logger(TokenBlacklistService.name);
  private readonly redisClient: Redis;

  constructor(@Optional() redisClient?: Redis) {
    if (redisClient) {
      this.redisClient = redisClient;
    } else {
      const redisUri = process.env['REDIS_URI'] || 'redis://localhost:6379';
      this.redisClient = new Redis(redisUri, {
        lazyConnect: true,
        maxRetriesPerRequest: 1,
        enableOfflineQueue: false,
      });
      this.redisClient.on('error', (err) => {
        this.logger.warn(`Aviso de conexión Redis: ${err.message}`);
      });
    }
  }

  private hashToken(token: string): string {
    return crypto.createHash('sha256').update(token).digest('hex');
  }

  async revokeToken(token: string, ttlSeconds: number): Promise<void> {
    if (ttlSeconds <= 0) {
      return;
    }
    const hash = this.hashToken(token);
    const key = `auth:blacklist:${hash}`;
    try {
      await this.redisClient.set(key, '1', 'EX', ttlSeconds);
    } catch (error) {
      this.logger.error(
        `Error al revocar token en Redis: ${(error as Error).message}`
      );
    }
  }

  async isTokenRevoked(token: string): Promise<boolean> {
    const hash = this.hashToken(token);
    const key = `auth:blacklist:${hash}`;
    try {
      const exists = await this.redisClient.exists(key);
      return exists === 1;
    } catch (error) {
      this.logger.error(
        `Error al consultar revocación de token en Redis: ${(error as Error).message}`
      );
      return false;
    }
  }

  async onModuleDestroy(): Promise<void> {
    try {
      await this.redisClient.quit();
    } catch {
      // Ignorar errores durante el apagado del proceso
    }
  }
}
