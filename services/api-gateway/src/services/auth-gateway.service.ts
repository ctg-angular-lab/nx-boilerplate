import {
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
  IGooglePreFillProfile,
  IGoogleInvitationContext,
  IGooglePreFillResponse,
} from '@nx-boilerplate/api-interfaces';
import { CompleteRegistrationDto } from '@nx-boilerplate/shared-dtos';
import { JwtService } from './jwt.service';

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
  private readonly oauth2Client: InstanceType<typeof google.auth.OAuth2>;

  constructor(
    @Inject('PROCEDURES_SERVICE')
    private readonly proceduresClient: ClientProxy,
    private readonly jwtService: JwtService
  ) {
    const clientId = process.env['GOOGLE_CLIENT_ID'] || '';
    const clientSecret = process.env['GOOGLE_CLIENT_SECRET'] || '';
    const redirectUri =
      process.env['GOOGLE_REDIRECT_URI'] ||
      'http://localhost:4202/oauth2callback';

    this.oauth2Client = new google.auth.OAuth2(
      clientId,
      clientSecret,
      redirectUri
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

        const { tokens } = await this.oauth2Client.getToken({
          code,
          redirect_uri: effectiveRedirectUri,
        });
        this.oauth2Client.setCredentials(tokens);

        const oauth2 = google.oauth2({
          auth: this.oauth2Client,
          version: 'v2',
        });
        const userInfo = await oauth2.userinfo.get();

        email = userInfo.data.email || '';
        givenName = userInfo.data.given_name || '';
        familyName = userInfo.data.family_name || '';
        picture = userInfo.data.picture || undefined;
        refreshToken = tokens.refresh_token || undefined;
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

    return {
      isRegistered: false,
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
}
