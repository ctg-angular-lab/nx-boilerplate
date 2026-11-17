import { Injectable, Logger } from '@nestjs/common';
import * as crypto from 'crypto';

@Injectable()
export class CalendarTokenDecryptUtil {
  private readonly logger = new Logger(CalendarTokenDecryptUtil.name);
  private readonly algorithm = 'aes-256-gcm';
  private readonly key: Buffer;

  constructor() {
    const rawKey =
      process.env['REFRESH_TOKEN_ENCRYPTION_KEY'] ||
      process.env['JWT_SECRET'] ||
      'nx-boilerplate-default-dev-secret-key-change-in-production';

    if (rawKey.length === 64 && /^[0-9a-fA-F]+$/.test(rawKey)) {
      this.key = Buffer.from(rawKey, 'hex');
    } else {
      this.key = crypto.createHash('sha256').update(rawKey).digest();
    }
  }

  /**
   * Descifra el refresh_token cifrado con AES-256-GCM (formato: iv:authTag:encrypted)
   */
  decrypt(encryptedText: string): string | null {
    if (!encryptedText) {
      return null;
    }

    try {
      const parts = encryptedText.split(':');
      if (parts.length !== 3) {
        throw new Error('Formato de texto cifrado inválido');
      }

      const [ivHex, authTagHex, encryptedHex] = parts;
      const iv = Buffer.from(ivHex, 'hex');
      const authTag = Buffer.from(authTagHex, 'hex');
      const encrypted = Buffer.from(encryptedHex, 'hex');

      const decipher = crypto.createDecipheriv(this.algorithm, this.key, iv);
      decipher.setAuthTag(authTag);

      const decrypted = Buffer.concat([
        decipher.update(encrypted),
        decipher.final(),
      ]);

      return decrypted.toString('utf8');
    } catch (error) {
      this.logger.error(
        `Error al descifrar token de Google Calendar: ${(error as Error).message}`
      );
      return null;
    }
  }
}
