import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import { CompleteRegistrationDto } from '@nx-boilerplate/shared-dtos';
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
}
