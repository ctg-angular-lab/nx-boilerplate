import { Injectable, Logger } from '@nestjs/common';
import * as crypto from 'crypto';

@Injectable()
export class TokenEncryptionUtil {
  private readonly logger = new Logger(TokenEncryptionUtil.name);
  private readonly algorithm = 'aes-256-gcm';
  private readonly key: Buffer;

  constructor() {
    const rawKey =
      process.env['REFRESH_TOKEN_ENCRYPTION_KEY'] ||
      process.env['JWT_SECRET'] ||
      'nx-boilerplate-default-dev-secret-key-change-in-production';

    // Asegurar 32 bytes (256 bits) para AES-256-GCM
    if (rawKey.length === 64 && /^[0-9a-fA-F]+$/.test(rawKey)) {
      this.key = Buffer.from(rawKey, 'hex');
    } else {
      this.key = crypto.createHash('sha256').update(rawKey).digest();
    }
  }

  /**
   * Cifra un texto plano (como el refresh_token de Google) usando AES-256-GCM.
   * Formato resultante: "ivHex:authTagHex:encryptedHex"
   */
  encrypt(plainText: string): string {
    if (!plainText) {
      throw new Error('El texto a cifrar no puede estar vacío');
    }

    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv(this.algorithm, this.key, iv);

    const encrypted = Buffer.concat([
      cipher.update(plainText, 'utf8'),
      cipher.final(),
    ]);

    const authTag = cipher.getAuthTag();

    return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
  }

  /**
   * Descifra un texto previamente cifrado con encrypt().
   */
  decrypt(encryptedText: string): string {
    if (!encryptedText) {
      throw new Error('El texto a descifrar no puede estar vacío');
    }

    const parts = encryptedText.split(':');
    if (parts.length !== 3) {
      throw new Error('Formato de texto cifrado inválido. Se esperaba "iv:tag:data"');
    }

    const [ivHex, authTagHex, encryptedHex] = parts;
    const iv = Buffer.from(ivHex, 'hex');
    const authTag = Buffer.from(authTagHex, 'hex');
    const encryptedData = Buffer.from(encryptedHex, 'hex');

    const decipher = crypto.createDecipheriv(this.algorithm, this.key, iv);
    decipher.setAuthTag(authTag);

    const decrypted = Buffer.concat([
      decipher.update(encryptedData),
      decipher.final(),
    ]);

    return decrypted.toString('utf8');
  }
}
