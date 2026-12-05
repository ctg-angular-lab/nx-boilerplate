import { Injectable, UnauthorizedException } from '@nestjs/common';
import * as crypto from 'crypto';

export interface JwtSignOptions {
  expiresInSeconds?: number;
}

@Injectable()
export class JwtService {
  private readonly secret: string;

  constructor() {
    this.secret =
      process.env['JWT_SECRET'] ||
      'nx-boilerplate-dev-jwt-super-secret-key-change-in-prod';
  }

  /**
   * Codifica un objeto en Base64Url
   */
  private base64UrlEncode(str: string): string {
    return Buffer.from(str)
      .toString('base64')
      .replace(/=/g, '')
      .replace(/\+/g, '-')
      .replace(/\//g, '_');
  }

  /**
   * Decodifica un string Base64Url
   */
  private base64UrlDecode(str: string): string {
    let base64 = str.replace(/-/g, '+').replace(/_/g, '/');
    while (base64.length % 4) {
      base64 += '=';
    }
    return Buffer.from(base64, 'base64').toString('utf8');
  }

  /**
   * Firma un payload arbitrario devolviendo un JWT en formato header.payload.signature
   */
  sign(payload: Record<string, unknown>, options?: JwtSignOptions): string {
    const header = {
      alg: 'HS256',
      typ: 'JWT',
    };

    const now = Math.floor(Date.now() / 1000);
    const enrichedPayload: Record<string, unknown> = {
      ...payload,
      iat: now,
    };

    if (options?.expiresInSeconds) {
      enrichedPayload['exp'] = now + options.expiresInSeconds;
    }

    const headerEncoded = this.base64UrlEncode(JSON.stringify(header));
    const payloadEncoded = this.base64UrlEncode(JSON.stringify(enrichedPayload));

    const signature = crypto
      .createHmac('sha256', this.secret)
      .update(`${headerEncoded}.${payloadEncoded}`)
      .digest('base64')
      .replace(/=/g, '')
      .replace(/\+/g, '-')
      .replace(/\//g, '_');

    return `${headerEncoded}.${payloadEncoded}.${signature}`;
  }

  /**
   * Verifica la integridad y vigencia de un JWT.
   * Lanza UnauthorizedException si la firma no coincide o el token ha expirado.
   */
  verify<T = Record<string, unknown>>(token: string): T {
    if (!token || typeof token !== 'string') {
      throw new UnauthorizedException('Token de autenticación no proporcionado');
    }

    const parts = token.split('.');
    if (parts.length !== 3) {
      throw new UnauthorizedException('Formato de token inválido');
    }

    const [headerEncoded, payloadEncoded, signatureProvided] = parts;

    const expectedSignature = crypto
      .createHmac('sha256', this.secret)
      .update(`${headerEncoded}.${payloadEncoded}`)
      .digest('base64')
      .replace(/=/g, '')
      .replace(/\+/g, '-')
      .replace(/\//g, '_');

    // Comparación segura en tiempo constante para evitar ataques de temporización
    const sigBufferA = Buffer.from(signatureProvided);
    const sigBufferB = Buffer.from(expectedSignature);

    if (
      sigBufferA.length !== sigBufferB.length ||
      !crypto.timingSafeEqual(sigBufferA, sigBufferB)
    ) {
      throw new UnauthorizedException('Firma de token inválida');
    }

    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(this.base64UrlDecode(payloadEncoded));
    } catch {
      throw new UnauthorizedException('Payload de token corrupto');
    }

    const now = Math.floor(Date.now() / 1000);
    if (typeof payload['exp'] === 'number' && payload['exp'] < now) {
      throw new UnauthorizedException(
        'El token ha expirado. Por favor inicie sesión nuevamente'
      );
    }

    return payload as T;
  }
}
