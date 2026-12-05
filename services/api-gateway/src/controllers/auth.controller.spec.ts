import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Test, TestingModule } from '@nestjs/testing';
import { AuthController } from './auth.controller';
import { AuthGatewayService } from '../services/auth-gateway.service';
import {
  GoogleExchangeCodeDto,
  CompleteRegistrationDto,
} from '@nx-boilerplate/shared-dtos';

describe('AuthController', () => {
  let controller: AuthController;
  let service: AuthGatewayService;

  const mockAuthGatewayService = {
    exchangeGoogleCode: vi.fn(),
    register: vi.fn(),
    reauthorizeCalendar: vi.fn(),
    getSession: vi.fn(),
    logout: vi.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [
        {
          provide: AuthGatewayService,
          useValue: mockAuthGatewayService,
        },
      ],
    }).compile();

    controller = module.get<AuthController>(AuthController);
    service = module.get<AuthGatewayService>(AuthGatewayService);
  });

  it('debe estar definido', () => {
    expect(controller).toBeDefined();
  });

  it('debe delegar googleExchange al servicio con el código recibido', async () => {
    const dto: GoogleExchangeCodeDto = { code: 'auth-code-123' };
    const expectedResponse = {
      isRegistered: true,
      session: {
        accessToken: 'jwt-access',
        user: { email: 'doc@clinica.com' } as never,
        workspace: { consultorioId: 'consultorio-001', nombre_consultorio: 'Sanitas' },
      },
    };
    mockAuthGatewayService.exchangeGoogleCode.mockResolvedValue(expectedResponse);

    const result = await controller.googleExchange(dto);

    expect(result).toEqual(expectedResponse);
    expect(service.exchangeGoogleCode).toHaveBeenCalledWith(
      'auth-code-123',
      undefined
    );
  });

  it('debe delegar register al servicio con el payload de registro', async () => {
    const dto = {
      onboardingToken: 'token-valido',
      cedula: '12345678',
      nombres: 'Laura',
      apellidos: 'Castro',
      celular: '3109876543',
      profesion: 'Médico General',
      horarioTrabajo: { diasLaborales: ['Lunes'], horaInicio: '08:00', horaFin: '17:00' },
    } as CompleteRegistrationDto;

    const expectedResponse = {
      accessToken: 'jwt-token-new',
      user: { email: 'laura@clinica.com' } as never,
      workspace: { consultorioId: 'consultorio-002', nombre_consultorio: 'consultorio-002' },
    };
    mockAuthGatewayService.register.mockResolvedValue(expectedResponse);

    const result = await controller.register(dto);

    expect(result).toEqual(expectedResponse);
    expect(service.register).toHaveBeenCalledWith(dto);
  });

  it('debe delegar reauthorizeCalendar al servicio con authorization header y body', async () => {
    const authHeader = 'Bearer token-jwt-123';
    const body = { code: 'google-code-999', redirectUri: 'http://localhost:4200/login' };
    const expectedResponse = {
      isCalendarLinked: true,
      user: { email: 'doc@clinica.com', isCalendarLinked: true } as never,
    };
    mockAuthGatewayService.reauthorizeCalendar.mockResolvedValue(expectedResponse);

    const result = await controller.reauthorizeCalendar(authHeader, body);

    expect(result).toEqual(expectedResponse);
    expect(service.reauthorizeCalendar).toHaveBeenCalledWith(
      authHeader,
      'google-code-999',
      'http://localhost:4200/login'
    );
  });

  it('debe delegar getSession al servicio con authorization header', async () => {
    const authHeader = 'Bearer token-jwt-123';
    const expectedResponse = {
      user: { email: 'doc@clinica.com' } as never,
      workspace: { consultorioId: 'consultorio-001', nombre_consultorio: 'Sanitas' },
    };
    mockAuthGatewayService.getSession.mockResolvedValue(expectedResponse);

    const result = await controller.getSession(authHeader);

    expect(result).toEqual(expectedResponse);
    expect(service.getSession).toHaveBeenCalledWith(authHeader);
  });

  it('debe delegar logout al servicio con authorization header', async () => {
    const authHeader = 'Bearer token-jwt-123';
    const expectedResponse = { message: 'Sesión cerrada exitosamente' };
    mockAuthGatewayService.logout.mockResolvedValue(expectedResponse);

    const result = await controller.logout(authHeader);

    expect(result).toEqual(expectedResponse);
    expect(service.logout).toHaveBeenCalledWith(authHeader);
  });
});
