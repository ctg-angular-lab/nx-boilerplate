import { Controller, UsePipes, ValidationPipe } from '@nestjs/common';
import { EventPattern, MessagePattern, Payload } from '@nestjs/microservices';
import {
  CompleteRegistrationDto,
  GoogleTokenRevokedEventDto,
} from '@nx-boilerplate/shared-dtos';
import { ProceduresDomainService } from '@nx-boilerplate/backend/procedures-domain';

@Controller()
export class AuthMessageController {
  constructor(
    private readonly proceduresDomainService: ProceduresDomainService
  ) {}

  @MessagePattern('auth.google-exchange')
  async googleExchange(
    @Payload()
    payload: {
      email: string;
      given_name: string;
      family_name: string;
      picture?: string;
      refreshToken?: string;
    }
  ) {
    return this.proceduresDomainService.googleExchange(payload);
  }

  @MessagePattern('auth.complete-registration')
  async completeRegistration(
    @Payload()
    payload: {
      dto: CompleteRegistrationDto;
      googleProfile: {
        email: string;
        avatarUrl?: string;
        refreshToken?: string;
      };
    }
  ) {
    return this.proceduresDomainService.completeRegistration(payload);
  }

  /** Evento emitido por scheduling-service cuando Google rechaza el refresh token (invalid_grant) */
  @EventPattern('google.token.revoked')
  @UsePipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    })
  )
  async onGoogleTokenRevoked(@Payload() dto: GoogleTokenRevokedEventDto) {
    await this.proceduresDomainService.markCalendarAsUnlinked(dto.email);
  }

  @MessagePattern('auth.update-calendar-token')
  async updateCalendarToken(
    @Payload() payload: { email: string; refreshToken: string }
  ) {
    return this.proceduresDomainService.updateCalendarToken(payload);
  }

  @MessagePattern('auth.get-session')
  async getSession(@Payload() payload: { email: string }) {
    return this.proceduresDomainService.getSession(payload.email);
  }
}
