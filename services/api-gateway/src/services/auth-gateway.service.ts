import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  InternalServerErrorException,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { firstValueFrom, timeout } from 'rxjs';
import { google } from 'googleapis';
import {
  IAuthSessionResponse,
  IAuthUser,
  IAuthWorkspace,
  IUserLoggedOutEvent,
  GOOGLE_CALENDAR_EVENTS_SCOPE,
  IReauthorizeCalendarResponse,
  IGooglePreFillProfile,
  IGoogleInvitationContext,
  IGooglePreFillResponse,
} from '@nx-boilerplate/api-interfaces';
import { CompleteRegistrationDto } from '@nx-boilerplate/shared-dtos';
import { JwtService } from './jwt.service';
import { TokenBlacklistService } from './token-blacklist.service';

interface OnboardingTokenPayload {
  email: string;
  nombres?: string;
  apellidos?: string;
  avatarUrl?: string;
  refreshToken?: string;
}

@Injectable()
export class AuthGatewayService {
  private readonly logger = new Logger(AuthGatewayService.name);

  constructor(
    @Inject('PROCEDURES_SERVICE')
    private readonly proceduresClient: ClientProxy,
    private readonly jwtService: JwtService,
    private readonly tokenBlacklistService: TokenBlacklistService
  ) {
  }

  /** Cliente OAuth2 nuevo por petición: evita compartir credenciales entre usuarios concurrentes */
  private createOAuthClient(): InstanceType<typeof google.auth.OAuth2> {
    return new google.auth.OAuth2(
      process.env['GOOGLE_CLIENT_ID'] || '',
      process.env['GOOGLE_CLIENT_SECRET'] || '',
      process.env['GOOGLE_REDIRECT_URI'] || 'http://localhost:4202/oauth2callback'
    );
  }

  /**
   * Re-vincula Google Calendar (autorización incremental).
   * La identidad sale SIEMPRE del JWT verificado, nunca del body.
   */
  async reauthorizeCalendar(
    authorizationHeader: string | undefined,
    code: string,
    redirectUri?: string
  ): Promise<IReauthorizeCalendarResponse> {
    const bearer = authorizationHeader?.startsWith('Bearer ')
      ? authorizationHeader.substring(7).trim()
      : '';
    const session = this.jwtService.verify<{ email?: string }>(bearer);
    const sessionEmail = session.email?.trim().toLowerCase();
    if (!sessionEmail) {
      throw new UnauthorizedException('Token de sesión inválido');
    }

    let refreshToken: string | undefined;

    if (process.env['GOOGLE_CLIENT_ID'] && process.env['GOOGLE_CLIENT_SECRET']) {
      try {
        const client = this.createOAuthClient();
        const { tokens } = await client.getToken({
          code,
          redirect_uri:
            redirectUri ||
            process.env['GOOGLE_REDIRECT_URI'] ||
            'http://localhost:4200/login',
        });
        client.setCredentials(tokens);

        const userInfo = await google
          .oauth2({ auth: client, version: 'v2' })
          .userinfo.get();
        const googleEmail = userInfo.data.email?.trim().toLowerCase();

        if (googleEmail !== sessionEmail) {
          throw new ForbiddenException(
            'La cuenta de Google autorizada no coincide con la sesión activa'
          );
        }
        if (!tokens.scope?.split(' ').includes(GOOGLE_CALENDAR_EVENTS_SCOPE)) {
          throw new BadRequestException({
            code: 'CALENDAR_SCOPE_NOT_GRANTED',
            message: 'Debes aceptar el permiso de Google Calendar para continuar',
          });
        }
        if (!tokens.refresh_token) {
          throw new BadRequestException(
            'Google no entregó un refresh token. Reintenta la vinculación aceptando el consentimiento'
          );
        }
        refreshToken = tokens.refresh_token;
      } catch (error: unknown) {
        if (
          error instanceof ForbiddenException ||
          error instanceof BadRequestException
        ) {
          throw error;
        }
        this.logger.error(
          `Error en reautorización de calendario: ${(error as Error).message}`
        );
        throw new UnauthorizedException(
          'No fue posible validar el código con Google'
        );
      }
    } else {
      this.logger.warn('Sin credenciales de Google: reautorización simulada (desarrollo).');
      refreshToken = 'mock-dev-refresh-token';
    }

    return firstValueFrom(
      this.proceduresClient
        .send<IReauthorizeCalendarResponse>('auth.update-calendar-token', {
          email: sessionEmail,
          refreshToken,
        })
        .pipe(timeout(10000))
    );
  }

  /** Estado vigente de la sesión (refresca isCalendarLinked sin nuevo login) */
  async getSession(
    authorizationHeader: string | undefined
  ): Promise<{ user: IAuthUser; workspace: IAuthWorkspace }> {
    const bearer = authorizationHeader?.startsWith('Bearer ')
      ? authorizationHeader.substring(7).trim()
      : '';
    const session = this.jwtService.verify<{ email?: string }>(bearer);
    if (!session.email) {
      throw new UnauthorizedException('Token de sesión inválido');
    }
    return firstValueFrom(
      this.proceduresClient
        .send<{ user: IAuthUser; workspace: IAuthWorkspace }>('auth.get-session', {
          email: session.email,
        })
        .pipe(timeout(10000))
    );
  }

  /**
   * Intercambia el authorization code de Google por tokens de usuario y verifica el estado de registro
   */
  async exchangeGoogleCode(
    code: string,
    redirectUri?: string
  ): Promise<IGooglePreFillResponse> {
    let email = '';
    let givenName = '';
    let familyName = '';
    let picture: string | undefined;
    let refreshToken: string | undefined;

    // 1. Obtener perfil de Google
    try {
      if (
        process.env['GOOGLE_CLIENT_ID'] &&
        process.env['GOOGLE_CLIENT_SECRET']
      ) {
        const effectiveRedirectUri =
          redirectUri ||
          process.env['GOOGLE_REDIRECT_URI'] ||
          'http://localhost:4200/login';

        const client = this.createOAuthClient();
        const { tokens } = await client.getToken({
          code,
          redirect_uri: effectiveRedirectUri,
        });
        client.setCredentials(tokens);

        const oauth2 = google.oauth2({
          auth: client,
          version: 'v2',
        });
        const userInfo = await oauth2.userinfo.get();

        email = userInfo.data.email || '';
        givenName = userInfo.data.given_name || '';
        familyName = userInfo.data.family_name || '';
        picture = userInfo.data.picture || undefined;

        const grantedScopes = tokens.scope ? tokens.scope.split(' ') : [];
        const hasCalendarScope =
          grantedScopes.includes(GOOGLE_CALENDAR_EVENTS_SCOPE) ||
          grantedScopes.includes('https://www.googleapis.com/auth/calendar');
        refreshToken = hasCalendarScope ? tokens.refresh_token || undefined : undefined;
      } else {
        // Modo Desarrollo / Mock para pruebas sin credenciales reales de Google Cloud
        this.logger.warn(
          'GOOGLE_CLIENT_ID o GOOGLE_CLIENT_SECRET no configurados. Usando decodificación simulada de desarrollo.'
        );

        if (code.includes('@')) {
          email = code.trim().toLowerCase();
          givenName = 'Usuario';
          familyName = 'Pruebas';
        } else {
          try {
            const decoded = JSON.parse(
              Buffer.from(code, 'base64').toString('utf8')
            );
            email = decoded.email || 'doctor.test@clinica.com';
            givenName = decoded.given_name || 'Dr. Mock';
            familyName = decoded.family_name || 'Dev';
            picture = decoded.picture;
            refreshToken = decoded.refresh_token || 'mock-dev-refresh-token';
          } catch {
            email = 'doctor.dev@nxboilerplate.com';
            givenName = 'Médico';
            familyName = 'Desarrollo';
            refreshToken = 'mock-dev-refresh-token';
          }
        }
      }
    } catch (error: unknown) {
      const err = error as Error;
      this.logger.error(
        `Error intercambiando código con Google: ${err.message}`,
        err.stack
      );
      throw new UnauthorizedException(
        `No fue posible validar el código con Google: ${err.message}`
      );
    }

    if (!email) {
      throw new UnauthorizedException(
        'Google no proporcionó una dirección de correo válida'
      );
    }

    // 2. Consultar al microservicio Procedures/Auth mediante RabbitMQ
    const rmqResponse = await firstValueFrom(
      this.proceduresClient
        .send('auth.google-exchange', {
          email,
          given_name: givenName,
          family_name: familyName,
          picture,
          refreshToken,
        })
        .pipe(timeout(10000))
    );

    // 3. Caso: Usuario ya registrado y activo -> emitir accessToken de sesión directa
    if (rmqResponse.isRegistered && rmqResponse.user && rmqResponse.workspace) {
      const user: IAuthUser = rmqResponse.user;
      const workspace: IAuthWorkspace = rmqResponse.workspace;

      const accessToken = this.jwtService.sign(
        {
          sub: user.email,
          email: user.email,
          cedula: user.cedula,
          consultorioId: user.consultorioId,
          rol: user.rol,
        },
        { expiresInSeconds: 86400 } // 24 horas
      );

      const session: IAuthSessionResponse = {
        accessToken,
        user,
        workspace,
      };

      return {
        isRegistered: true,
        session,
      };
    }

    // 4. Caso: Usuario nuevo o invitado -> emitir onboardingToken temporal firmado (15 min)
    const onboardingTokenPayload: OnboardingTokenPayload = {
      email,
      nombres: givenName,
      apellidos: familyName,
      avatarUrl: picture,
      refreshToken: rmqResponse.refreshToken || refreshToken,
    };

    const onboardingToken = this.jwtService.sign(
      onboardingTokenPayload as unknown as Record<string, unknown>,
      { expiresInSeconds: 900 } // 15 minutos
    );

    const resolvedRefreshToken = rmqResponse.refreshToken || refreshToken;
    return {
      isRegistered: false,
      needsCalendarConsent: !resolvedRefreshToken,
      onboardingToken,
      prefill: rmqResponse.prefill,
      invitation: rmqResponse.invitation,
    };
  }

  /**
   * Completa el registro del consultorio y usuario en una transacción ACID
   */
  async register(
    dto: CompleteRegistrationDto
  ): Promise<IAuthSessionResponse> {
    // 1. Validar el token de onboarding
    const tokenData =
      this.jwtService.verify<OnboardingTokenPayload>(dto.onboardingToken);

    if (!tokenData || !tokenData.email) {
      throw new UnauthorizedException(
        'El token de onboarding no contiene información de usuario válida'
      );
    }

    // 2. Enviar la petición de registro completo al microservicio con RabbitMQ
    const result = await firstValueFrom(
      this.proceduresClient
        .send('auth.complete-registration', {
          dto,
          googleProfile: {
            email: tokenData.email,
            avatarUrl: tokenData.avatarUrl,
            refreshToken: tokenData.refreshToken,
          },
        })
        .pipe(timeout(12000))
    );

    const user: IAuthUser = result.user;
    const workspace: IAuthWorkspace = result.workspace;

    // 3. Emitir accessToken permanente de sesión
    const accessToken = this.jwtService.sign(
      {
        sub: user.email,
        email: user.email,
        cedula: user.cedula,
        consultorioId: user.consultorioId,
        rol: user.rol,
      },
      { expiresInSeconds: 86400 }
    );

    return {
      accessToken,
      user,
      workspace,
    };
  }

  /**
   * Cierre de sesión idempotente con revocación en Redis y evento de auditoría.
   */
  async logout(
    authorizationHeader: string | undefined
  ): Promise<{ message: string }> {
    const bearer = authorizationHeader?.startsWith('Bearer ')
      ? authorizationHeader.substring(7).trim()
      : '';

    if (!bearer) {
      return { message: 'Sesión cerrada exitosamente' };
    }

    try {
      const payload = this.jwtService.verify<{
        email?: string;
        consultorioId?: string;
        exp?: number;
      }>(bearer);

      const now = Math.floor(Date.now() / 1000);
      const ttl = (payload.exp ?? now) - now;

      if (ttl > 0) {
        await this.tokenBlacklistService.revokeToken(bearer, ttl);
      }

      if (payload.email) {
        const eventPayload: IUserLoggedOutEvent = {
          email: payload.email,
          consultorioId: payload.consultorioId || 'consultorio-default',
          loggedOutAt: new Date().toISOString(),
        };
        this.proceduresClient.emit('auth.user-logged-out', eventPayload);
      }
    } catch {
      // Logout idempotente: si el token expiró o la firma es inválida, responde 200 sin romper
    }

    return { message: 'Sesión cerrada exitosamente' };
  }
}
