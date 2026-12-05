import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Post,
} from '@nestjs/common';
import {
  GoogleExchangeCodeDto,
  CompleteRegistrationDto,
  ReauthorizeCalendarDto,
} from '@nx-boilerplate/shared-dtos';
import {
  IAuthSessionResponse,
  IAuthUser,
  IAuthWorkspace,
  IGooglePreFillResponse,
  IReauthorizeCalendarResponse,
} from '@nx-boilerplate/api-interfaces';
import { AuthGatewayService } from '../services/auth-gateway.service';

@Controller('auth')
export class AuthController {
  constructor(private readonly authGatewayService: AuthGatewayService) {}

  /**
   * Intercambia el código OAuth de Google para iniciar sesión o preparar el formulario de onboarding
   */
  @Post('google/exchange')
  @HttpCode(HttpStatus.OK)
  async googleExchange(
    @Body() body: GoogleExchangeCodeDto
  ): Promise<IGooglePreFillResponse> {
    return this.authGatewayService.exchangeGoogleCode(
      body.code,
      body.redirectUri
    );
  }

  /**
   * Registra un nuevo consultorio y médico inicial (Super_Admin) o afilia un médico invitado
   */
  @Post('register')
  @HttpCode(HttpStatus.CREATED)
  async register(
    @Body() body: CompleteRegistrationDto
  ): Promise<IAuthSessionResponse> {
    return this.authGatewayService.register(body);
  }

  /**
   * Re-vincula Google Calendar tras revocación (autorización incremental)
   */
  @Post('google/reauthorize-calendar')
  @HttpCode(HttpStatus.OK)
  async reauthorizeCalendar(
    @Headers('authorization') authorization: string | undefined,
    @Body() body: ReauthorizeCalendarDto
  ): Promise<IReauthorizeCalendarResponse> {
    return this.authGatewayService.reauthorizeCalendar(
      authorization,
      body.code,
      body.redirectUri
    );
  }

  /**
   * Estado vigente de la sesión (usuario + workspace) para refrescar el front
   */
  @Get('session')
  async getSession(
    @Headers('authorization') authorization: string | undefined
  ): Promise<{ user: IAuthUser; workspace: IAuthWorkspace }> {
    return this.authGatewayService.getSession(authorization);
  }

  /**
   * Cierre de sesión con revocación en lista negra de Redis y auditoría
   */
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  async logout(
    @Headers('authorization') authorization: string | undefined
  ): Promise<{ message: string }> {
    return this.authGatewayService.logout(authorization);
  }
}
