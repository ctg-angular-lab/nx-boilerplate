import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import {
  GoogleExchangeCodeDto,
  CompleteRegistrationDto,
} from '@nx-boilerplate/shared-dtos';
import {
  IAuthSessionResponse,
  IGooglePreFillResponse,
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
}
