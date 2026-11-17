import { describe, it, expect } from 'vitest';
import * as crypto from 'crypto';
import { CalendarTokenDecryptUtil } from './calendar-token-decrypt.util';

describe('CalendarTokenDecryptUtil', () => {
  const util = new CalendarTokenDecryptUtil();
  const rawKey =
    process.env['REFRESH_TOKEN_ENCRYPTION_KEY'] ||
    process.env['JWT_SECRET'] ||
    'nx-boilerplate-default-dev-secret-key-change-in-production';
  const key = crypto.createHash('sha256').update(rawKey).digest();

  function encryptHelper(text: string): string {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
    const authTag = cipher.getAuthTag();
    return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
  }

  it('debe descifrar correctamente un token cifrado con AES-256-GCM', () => {
    const plainToken = '1//0gMOCK_REFRESH_TOKEN_GOOGLE_CALENDAR_SECRET';
    const encrypted = encryptHelper(plainToken);

    const decrypted = util.decrypt(encrypted);
    expect(decrypted).toBe(plainToken);
  });

  it('debe retornar null si el texto está vacío', () => {
    expect(util.decrypt('')).toBeNull();
  });

  it('debe retornar null si el formato o la etiqueta de autenticación son inválidos', () => {
    expect(util.decrypt('formato:invalido')).toBeNull();
    expect(util.decrypt('iv:tag:badpayload')).toBeNull();
  });
});
