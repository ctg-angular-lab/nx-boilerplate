import { describe, it, expect, beforeEach } from 'vitest';
import { TokenEncryptionUtil } from './token-encryption.util';

describe('TokenEncryptionUtil', () => {
  let util: TokenEncryptionUtil;

  beforeEach(() => {
    util = new TokenEncryptionUtil();
  });

  it('debe cifrar y descifrar correctamente un token de texto plano', () => {
    const originalToken = '1//0gAbCdEfGhIjKlMnOpQrStUvWxYz_1234567890';

    const encrypted = util.encrypt(originalToken);
    expect(encrypted).not.toBe(originalToken);
    expect(encrypted.split(':')).toHaveLength(3);

    const decrypted = util.decrypt(encrypted);
    expect(decrypted).toBe(originalToken);
  });

  it('debe generar diferentes textos cifrados para el mismo texto plano gracias al IV aleatorio', () => {
    const token = 'sample-refresh-token';

    const enc1 = util.encrypt(token);
    const enc2 = util.encrypt(token);

    expect(enc1).not.toBe(enc2);
    expect(util.decrypt(enc1)).toBe(token);
    expect(util.decrypt(enc2)).toBe(token);
  });

  it('debe lanzar error al intentar cifrar un texto vacío', () => {
    expect(() => util.encrypt('')).toThrow(
      'El texto a cifrar no puede estar vacío'
    );
  });

  it('debe lanzar error al intentar descifrar un texto con formato corrupto', () => {
    expect(() => util.decrypt('formato-invalido')).toThrow(
      'Formato de texto cifrado inválido'
    );
  });

  it('debe fallar la autenticación si se manipula el authTag o los datos cifrados', () => {
    const original = 'secure-token';
    const encrypted = util.encrypt(original);
    const [iv, authTag, data] = encrypted.split(':');

    // Manipular datos cifrados
    const corruptedData = data.slice(0, -2) + (data.endsWith('0') ? '1' : '0');
    const corruptedEncrypted = `${iv}:${authTag}:${corruptedData}`;

    expect(() => util.decrypt(corruptedEncrypted)).toThrow();
  });
});
