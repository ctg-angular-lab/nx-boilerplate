import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '../services/jwt.service';
import { TokenBlacklistService } from '../services/token-blacklist.service';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    private readonly tokenBlacklistService: TokenBlacklistService
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const authHeader =
      request.headers?.['authorization'] || request.headers?.['Authorization'];

    if (
      !authHeader ||
      typeof authHeader !== 'string' ||
      !authHeader.startsWith('Bearer ')
    ) {
      throw new UnauthorizedException('Token de sesión requerido');
    }

    const token = authHeader.substring(7).trim();
    if (!token) {
      throw new UnauthorizedException('Token de sesión requerido');
    }

    // 1. Verificar firma criptográfica y vigencia (exp)
    const payload = this.jwtService.verify<Record<string, unknown>>(token);

    // 2. Verificar si el token fue invalidado en Redis (logout)
    const isRevoked = await this.tokenBlacklistService.isTokenRevoked(token);
    if (isRevoked) {
      throw new UnauthorizedException('La sesión ha sido cerrada');
    }

    // 3. Poblar request.user para extracción transparente en @CurrentConsultorio()
    request.user = payload;

    return true;
  }
}
