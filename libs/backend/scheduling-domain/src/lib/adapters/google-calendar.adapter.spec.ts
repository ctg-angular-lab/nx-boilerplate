import { describe, it, expect, beforeEach, vi } from 'vitest';
import { GoogleCalendarAdapter } from './google-calendar.adapter';
import { of } from 'rxjs';

describe('GoogleCalendarAdapter', () => {
  let adapter: GoogleCalendarAdapter;

  const mockDoctorTokenModel = {
    findOne: vi.fn(),
  };

  const mockDecryptUtil = {
    decrypt: vi.fn(),
  };

  const mockProceduresClient = {
    emit: vi.fn().mockReturnValue(of(true)),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    adapter = new GoogleCalendarAdapter(
      mockDoctorTokenModel as never,
      mockDecryptUtil as never,
      mockProceduresClient as never
    );
  });

  it('debe estar definido', () => {
    expect(adapter).toBeDefined();
  });

  describe('Detección de invalid_grant y emisión de evento de revocación', () => {
    it('debe emitir google.token.revoked a procedures_queue y retornar null en createEvent ante error invalid_grant', async () => {
      // Simular que el médico tiene token delegado
      mockDoctorTokenModel.findOne.mockReturnValue({
        exec: vi.fn().mockResolvedValue({
          email: 'doctor@clinica.com',
          isCalendarLinked: true,
          encryptedRefreshToken: 'cifrado-123',
        }),
      });
      mockDecryptUtil.decrypt.mockReturnValue('refresh-token-invalido');

      // Mockear getCalendarClient para que simule cliente delegado que arroja invalid_grant
      const invalidGrantError = new Error('invalid_grant');
      (invalidGrantError as unknown as { response: { data: { error: string } } }).response = {
        data: { error: 'invalid_grant' },
      };

      vi.spyOn(adapter as never, 'getCalendarClient').mockResolvedValue({
        client: {
          events: {
            insert: vi.fn().mockRejectedValue(invalidGrantError),
          },
        },
        delegated: true,
      } as never);

      const result = await adapter.createEvent({
        doctorEmail: 'doctor@clinica.com',
        patientEmail: 'paciente@gmail.com',
        patientFullName: 'Juan Pérez',
        procedureName: 'Consulta',
        startTime: new Date('2026-10-10T10:00:00Z'),
        endTime: new Date('2026-10-10T10:30:00Z'),
      });

      // Retorna null (modo degradado: la cita persiste sin romper)
      expect(result).toBeNull();

      // Emite evento por RabbitMQ
      expect(mockProceduresClient.emit).toHaveBeenCalledWith(
        'google.token.revoked',
        { email: 'doctor@clinica.com', reason: 'invalid_grant' }
      );
    });

    it('debe deduplicar la emisión del evento si ocurre repetidamente en la misma ventana', async () => {
      const invalidGrantError = new Error('invalid_grant');
      (invalidGrantError as unknown as { response: { data: { error: string } } }).response = {
        data: { error: 'invalid_grant' },
      };

      vi.spyOn(adapter as never, 'getCalendarClient').mockResolvedValue({
        client: {
          events: {
            insert: vi.fn().mockRejectedValue(invalidGrantError),
          },
        },
        delegated: true,
      } as never);

      await adapter.createEvent({
        doctorEmail: 'doctor@clinica.com',
        patientEmail: 'p1@gmail.com',
        patientFullName: 'P1',
        procedureName: 'Consulta',
        startTime: new Date('2026-10-10T10:00:00Z'),
        endTime: new Date('2026-10-10T10:30:00Z'),
      });

      await adapter.createEvent({
        doctorEmail: 'doctor@clinica.com',
        patientEmail: 'p2@gmail.com',
        patientFullName: 'P2',
        procedureName: 'Consulta',
        startTime: new Date('2026-10-10T11:00:00Z'),
        endTime: new Date('2026-10-10T11:30:00Z'),
      });

      // Se emite exactamente 1 vez por la ventana de deduplicación
      expect(mockProceduresClient.emit).toHaveBeenCalledTimes(1);
    });

    it('debe emitir google.token.revoked y degradar a null en createEvent cuando Google responde insufficient authentication scopes', async () => {
      const insufficientScopeError = new Error(
        'Request had insufficient authentication scopes.'
      );
      (
        insufficientScopeError as unknown as {
          response: {
            data: {
              error: {
                status: string;
                errors: Array<{ reason: string }>;
              };
            };
          };
        }
      ).response = {
        data: {
          error: {
            status: 'PERMISSION_DENIED',
            errors: [{ reason: 'insufficientPermissions' }],
          },
        },
      };

      vi.spyOn(adapter as never, 'getCalendarClient').mockResolvedValue({
        client: {
          events: {
            insert: vi.fn().mockRejectedValue(insufficientScopeError),
          },
        },
        delegated: true,
      } as never);

      const result = await adapter.createEvent({
        doctorEmail: 'drmoralesheano@gmail.com',
        patientEmail: 'paciente@gmail.com',
        patientFullName: 'Marcela Tabares',
        procedureName: 'Consulta General',
        startTime: new Date('2026-12-11T13:00:00.000Z'),
        endTime: new Date('2026-12-11T13:30:00.000Z'),
      });

      expect(result).toBeNull();
      expect(mockProceduresClient.emit).toHaveBeenCalledWith(
        'google.token.revoked',
        { email: 'drmoralesheano@gmail.com', reason: 'invalid_grant' }
      );
    });
  });
});
