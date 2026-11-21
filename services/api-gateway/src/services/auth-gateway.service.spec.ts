import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Test, TestingModule } from '@nestjs/testing';
import { of } from 'rxjs';
import { AuthGatewayService } from './auth-gateway.service';
import { JwtService } from './jwt.service';
import { TokenBlacklistService } from './token-blacklist.service';
import { CompleteRegistrationDto } from '@nx-boilerplate/shared-dtos';

describe('AuthGatewayService', () => {
  let service: AuthGatewayService;
  let jwtService: JwtService;

  const mockProceduresClient = {
    send: vi.fn(),
    emit: vi.fn(),
  };

  const mockTokenBlacklistService = {
    revokeToken: vi.fn().mockResolvedValue(undefined),
    isTokenRevoked: vi.fn().mockResolvedValue(false),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthGatewayService,
        JwtService,
        {
          provide: TokenBlacklistService,
          useValue: mockTokenBlacklistService,
        },
        {
          provide: 'PROCEDURES_SERVICE',
          useValue: mockProceduresClient,
        },
      ],
    }).compile();

    service = module.get<AuthGatewayService>(AuthGatewayService);
    jwtService = module.get<JwtService>(JwtService);
  });

  it('debe estar definido', () => {
    expect(service).toBeDefined();
  });

  describe('exchangeGoogleCode', () => {
    it('debe retornar sesión completa si el usuario ya está activo', async () => {
      mockProceduresClient.send.mockReturnValue(
        of({
          isRegistered: true,
          user: {
            email: 'doctor@clinica.com',
            cedula: '12345678',
            nombre_completo: 'Carlos Ruiz',
            consultorioId: 'consultorio-001',
            nombre_consultorio: 'Sanitas',
            rol: 'Super_Admin',
            status: 'ACTIVE',
          },
          workspace: {
            consultorioId: 'consultorio-001',
            nombre_consultorio: 'Sanitas',
          },
        })
      );

      const result = await service.exchangeGoogleCode('dev-doctor@clinica.com');

      expect(result.isRegistered).toBe(true);
      expect(result.session).toBeDefined();
      expect(result.session?.accessToken).toBeDefined();
      expect(result.session?.user.email).toBe('doctor@clinica.com');
      expect(result.session?.workspace.consultorioId).toBe('consultorio-001');
    });

    it('debe emitir un onboardingToken firmado si el usuario es nuevo', async () => {
      mockProceduresClient.send.mockReturnValue(
        of({
          isRegistered: false,
          prefill: {
            email: 'nuevo@clinica.com',
            nombres: 'Nuevo',
            apellidos: 'Usuario',
          },
          invitation: {
            isInvited: false,
          },
        })
      );

      const result = await service.exchangeGoogleCode('nuevo@clinica.com');

      expect(result.isRegistered).toBe(false);
      expect(result.onboardingToken).toBeDefined();
      expect(result.prefill?.email).toBe('nuevo@clinica.com');

      // Validar que el onboardingToken se pueda decodificar con el secret
      const decoded = jwtService.verify(result.onboardingToken!);
      expect(decoded['email']).toBe('nuevo@clinica.com');
    });
  });

  describe('register', () => {
    it('debe validar el onboardingToken y completar el registro', async () => {
      const onboardingToken = jwtService.sign(
        { email: 'dra.valeria@clinica.com', avatarUrl: 'https://avatar.png' },
        { expiresInSeconds: 900 }
      );

      const dto = {
        onboardingToken,
        cedula: '98765432',
        nombres: 'Valeria',
        apellidos: 'Duque',
        celular: '3009998877',
        profesion: 'Dermatóloga',
        nombre_consultorio: 'DermoClínica',
        horarioTrabajo: { diasLaborales: ['Lunes'], horaInicio: '08:00', horaFin: '17:00' },
      } as CompleteRegistrationDto;

      mockProceduresClient.send.mockReturnValue(
        of({
          user: {
            email: 'dra.valeria@clinica.com',
            cedula: '98765432',
            consultorioId: 'consultorio-003',
            nombre_consultorio: 'DermoClínica',
            rol: 'Super_Admin',
            status: 'ACTIVE',
          },
          workspace: {
            consultorioId: 'consultorio-003',
            nombre_consultorio: 'DermoClínica',
          },
        })
      );

      const result = await service.register(dto);

      expect(result.accessToken).toBeDefined();
      expect(result.user.email).toBe('dra.valeria@clinica.com');
      expect(result.workspace.consultorioId).toBe('consultorio-003');
    });
  });

  describe('reauthorizeCalendar', () => {
    it('debe enviar auth.update-calendar-token a procedures_queue con el email del JWT verificado', async () => {
      const token = jwtService.sign(
        { email: 'doctor@clinica.com', consultorioId: 'consultorio-001' },
        { expiresInSeconds: 3600 }
      );
      mockProceduresClient.send.mockReturnValue(
        of({
          isCalendarLinked: true,
          user: { email: 'doctor@clinica.com', isCalendarLinked: true },
        })
      );

      const result = await service.reauthorizeCalendar(
        `Bearer ${token}`,
        'mock-code',
        'http://localhost:4200/login'
      );

      expect(result.isCalendarLinked).toBe(true);
      expect(mockProceduresClient.send).toHaveBeenCalledWith(
        'auth.update-calendar-token',
        expect.objectContaining({ email: 'doctor@clinica.com' })
      );
    });

    it('debe lanzar UnauthorizedException si no se provee token o es inválido', async () => {
      await expect(
        service.reauthorizeCalendar(undefined, 'mock-code')
      ).rejects.toThrow();
    });
  });

  describe('getSession', () => {
    it('debe solicitar auth.get-session con el email del JWT verificado', async () => {
      const token = jwtService.sign(
        { email: 'doctor@clinica.com', consultorioId: 'consultorio-001' },
        { expiresInSeconds: 3600 }
      );
      mockProceduresClient.send.mockReturnValue(
        of({
          user: { email: 'doctor@clinica.com', isCalendarLinked: false },
          workspace: { consultorioId: 'consultorio-001' },
        })
      );

      const result = await service.getSession(`Bearer ${token}`);

      expect(result.user.email).toBe('doctor@clinica.com');
      expect(mockProceduresClient.send).toHaveBeenCalledWith(
        'auth.get-session',
        { email: 'doctor@clinica.com' }
      );
    });
  });

  describe('logout', () => {
    it('debe revocar el token en TokenBlacklistService y emitir auth.user-logged-out si el token es válido', async () => {
      const token = jwtService.sign(
        { email: 'doctor@clinica.com', consultorioId: 'consultorio-001' },
        { expiresInSeconds: 3600 }
      );

      const result = await service.logout(`Bearer ${token}`);

      expect(result.message).toBe('Sesión cerrada exitosamente');
      expect(mockTokenBlacklistService.revokeToken).toHaveBeenCalledWith(
        token,
        expect.any(Number)
      );
      expect(mockProceduresClient.emit).toHaveBeenCalledWith(
        'auth.user-logged-out',
        expect.objectContaining({
          email: 'doctor@clinica.com',
          consultorioId: 'consultorio-001',
          loggedOutAt: expect.any(String),
        })
      );
    });

    it('debe responder exitosamente y de forma idempotente si no hay token o es inválido', async () => {
      const resultEmpty = await service.logout(undefined);
      expect(resultEmpty.message).toBe('Sesión cerrada exitosamente');

      const resultInvalid = await service.logout('Bearer token-falso.invalido.123');
      expect(resultInvalid.message).toBe('Sesión cerrada exitosamente');
    });
  });
});
