import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Test, TestingModule } from '@nestjs/testing';
import { AuthMessageController } from './auth-message.controller';
import { ProceduresDomainService } from '@nx-boilerplate/backend/procedures-domain';
import { UserLoggedOutEventDto } from '@nx-boilerplate/shared-dtos';

describe('AuthMessageController', () => {
  let controller: AuthMessageController;
  let service: ProceduresDomainService;

  const mockProceduresDomainService = {
    googleExchange: vi.fn(),
    completeRegistration: vi.fn(),
    markCalendarAsUnlinked: vi.fn(),
    updateCalendarToken: vi.fn(),
    getSession: vi.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [AuthMessageController],
      providers: [
        {
          provide: ProceduresDomainService,
          useValue: mockProceduresDomainService,
        },
      ],
    }).compile();

    controller = module.get<AuthMessageController>(AuthMessageController);
    service = module.get<ProceduresDomainService>(ProceduresDomainService);
  });

  it('debe estar definido', () => {
    expect(controller).toBeDefined();
  });

  describe('auth.user-logged-out', () => {
    it('debe procesar el evento de auditoría de cierre de sesión sin lanzar excepciones', async () => {
      const dto: UserLoggedOutEventDto = {
        email: 'doctor@clinica.com',
        consultorioId: 'consultorio-001',
        loggedOutAt: new Date().toISOString(),
      };

      await expect(controller.onUserLoggedOut(dto)).resolves.toBeUndefined();
    });
  });

  describe('google.token.revoked', () => {
    it('debe delegar markCalendarAsUnlinked en ProceduresDomainService', async () => {
      await controller.onGoogleTokenRevoked({ email: 'doctor@clinica.com' });
      expect(service.markCalendarAsUnlinked).toHaveBeenCalledWith('doctor@clinica.com');
    });
  });

  describe('auth.update-calendar-token', () => {
    it('debe delegar updateCalendarToken en ProceduresDomainService', async () => {
      const payload = { email: 'doctor@clinica.com', refreshToken: 'rt-new' };
      await controller.updateCalendarToken(payload);
      expect(service.updateCalendarToken).toHaveBeenCalledWith(payload);
    });
  });

  describe('auth.get-session', () => {
    it('debe delegar getSession en ProceduresDomainService', async () => {
      await controller.getSession({ email: 'doctor@clinica.com' });
      expect(service.getSession).toHaveBeenCalledWith('doctor@clinica.com');
    });
  });
});
