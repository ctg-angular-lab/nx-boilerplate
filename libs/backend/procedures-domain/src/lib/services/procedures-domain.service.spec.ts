import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Test, TestingModule } from '@nestjs/testing';
import { getConnectionToken } from '@nestjs/mongoose';
import { RpcException } from '@nestjs/microservices';
import { IProcedure } from '@nx-boilerplate/api-interfaces';
import { CreateProfessionalDto } from '@nx-boilerplate/shared-dtos';
import { ProceduresDomainService } from './procedures-domain.service';
import { ProceduresRepository } from '../repositories/procedures.repository';
import { ActiveProfessionalDocument } from '../schemas/active-professional.schema';
import { ProcedureDocument } from '../schemas/procedure.schema';
import { TokenEncryptionUtil } from '../utils/token-encryption.util';

describe('ProceduresDomainService', () => {
  let service: ProceduresDomainService;
  let repository: ProceduresRepository;

  const mockSession = {
    startTransaction: vi.fn(),
    commitTransaction: vi.fn(),
    abortTransaction: vi.fn(),
    endSession: vi.fn(),
    withTransaction: vi.fn().mockImplementation((cb: () => Promise<unknown>) => cb()),
  };

  const mockConnection = {
    startSession: vi.fn().mockResolvedValue(mockSession),
  };

  const mockProcedures: IProcedure[] = [
    {
      idProcedimiento: 'PROC-EST-001',
      nombreProcedimiento: 'Armonización y Perfilado Labial con Ácido Hialurónico',
      valorStandar: 850000,
      duracionStandar: 45,
      medicosRelacionados: ['52890123', '1032456789'],
    },
    {
      idProcedimiento: 'PROC-EST-002',
      nombreProcedimiento: 'Aplicación de Toxina Botulínica',
      valorStandar: 720000,
      duracionStandar: 40,
      medicosRelacionados: ['52890123', '71345678'],
    },
  ];

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ProceduresDomainService,
        {
          provide: getConnectionToken(),
          useValue: mockConnection,
        },
        {
          provide: ProceduresRepository,
          useValue: {
            findAll: vi.fn().mockResolvedValue(mockProcedures),
            findById: vi.fn().mockImplementation((id: string) => {
              const found = mockProcedures.find((p) => p.idProcedimiento === id);
              return Promise.resolve(found || null);
            }),
            findByDoctor: vi.fn().mockImplementation((cedula: string) => {
              const filtered = mockProcedures.filter((p) =>
                p.medicosRelacionados.includes(cedula)
              );
              return Promise.resolve(filtered);
            }),
            findProfessionalByCedula: vi.fn(),
            createProfessional: vi.fn(),
            updateProfessional: vi.fn(),
            addDoctorToProcedures: vi.fn(),
            pullDoctorFromProcedures: vi.fn(),
            findAllDoctors: vi.fn(),
            findAllAreaCodes: vi.fn(),
            findAllCategories: vi.fn(),
            getNextProcedureId: vi.fn().mockResolvedValue('PROC-EST-006'),
            findByNameNormalized: vi.fn().mockResolvedValue(null),
            createProcedure: vi.fn(),
            updateProcedure: vi.fn(),
            softDeleteIfFree: vi.fn(),
            findUserByEmail: vi.fn().mockResolvedValue(null),
            findUsersByEmails: vi.fn().mockResolvedValue([]),
            countUsersByConsultorio: vi.fn().mockResolvedValue(1),
            updateUserByEmail: vi.fn().mockResolvedValue(null),
            upsertUserByEmail: vi.fn().mockImplementation((email, user) => Promise.resolve({ ...user, email })),
            getNextConsultorioId: vi.fn().mockResolvedValue('consultorio-001'),
            preCreateAffiliates: vi.fn().mockResolvedValue(undefined),
            markCalendarUnlinked: vi.fn().mockResolvedValue(true),
          },
        },
        TokenEncryptionUtil,
      ],
    }).compile();

    service = module.get<ProceduresDomainService>(ProceduresDomainService);
    repository = module.get<ProceduresRepository>(ProceduresRepository);
  });

  it('debe estar definido', () => {
    expect(service).toBeDefined();
  });

  it('debe retornar todos los procedimientos con getAll', async () => {
    const result = await service.getAll();
    expect(result).toHaveLength(2);
    expect(repository.findAll).toHaveBeenCalled();
  });

  it('debe retornar un procedimiento por su id con getById', async () => {
    const result = await service.getById('PROC-EST-001');
    expect(result.nombreProcedimiento).toContain('Armonización');
    expect(repository.findById).toHaveBeenCalledWith('PROC-EST-001');
  });

  it('debe lanzar RpcException 404 si el id no existe', async () => {
    try {
      await service.getById('INEXISTENTE');
      expect.unreachable('Se esperaba que lanzara RpcException');
    } catch (error: unknown) {
      expect(error).toBeInstanceOf(RpcException);
      const rpcError = error as RpcException;
      const errPayload = rpcError.getError();
      expect(errPayload).toEqual(
        expect.objectContaining({
          status: 'error',
          code: 404,
          message: 'Procedimiento médico no encontrado',
        })
      );
    }
  });

  it('debe filtrar los procedimientos por médico con getByDoctor', async () => {
    const result = await service.getByDoctor('71345678');
    expect(result).toHaveLength(1);
    expect(result[0].idProcedimiento).toBe('PROC-EST-002');
    expect(repository.findByDoctor).toHaveBeenCalledWith('71345678');
  });

  describe('getDoctorsByProcedureId', () => {
    it('debe retornar los médicos asociados al procedimiento', async () => {
      const mockDoctors = [
        {
          cedula: '52890123',
          nombres: 'Dra. María',
          apellidos: 'Gómez',
          email: 'maria.gomez@clinica.com',
          profesion: 'Dermatóloga Estética',
          procedimientosRelacionados: ['PROC-EST-001'],
          horarioTrabajo: {
            diasLaborales: ['Lunes', 'Miércoles', 'Viernes'],
            horaInicio: '08:00',
            horaFin: '17:00',
          },
        },
      ];

      (repository as unknown as { findDoctorsByCedulas: ReturnType<typeof vi.fn> }).findDoctorsByCedulas =
        vi.fn().mockResolvedValue(mockDoctors);

      const result = await service.getDoctorsByProcedureId('PROC-EST-001');

      expect(result).toHaveLength(1);
      expect(result[0].cedula).toBe('52890123');
      expect(result[0].nombres).toBe('Dra. María');
      expect(result[0].profesion).toBe('Dermatóloga Estética');
      expect(repository.findDoctorsByCedulas).toHaveBeenCalledWith(['52890123', '1032456789']);
    });

    it('debe retornar arreglo vacío si el procedimiento no tiene médicos relacionados', async () => {
      const procWithoutDoctors: IProcedure = {
        idProcedimiento: 'PROC-SIN-MEDICOS',
        nombreProcedimiento: 'Procedimiento Sin Médicos',
        valorStandar: 100000,
        duracionStandar: 30,
        medicosRelacionados: [],
      };

      vi.spyOn(repository, 'findById').mockResolvedValueOnce(procWithoutDoctors);

      const result = await service.getDoctorsByProcedureId('PROC-SIN-MEDICOS');

      expect(result).toEqual([]);
    });

    it('debe lanzar RpcException 404 si el procedimiento no existe al consultar médicos', async () => {
      try {
        await service.getDoctorsByProcedureId('PROC-INEXISTENTE');
        expect.unreachable('Se esperaba que lanzara RpcException');
      } catch (error: unknown) {
        expect(error).toBeInstanceOf(RpcException);
        const rpcError = error as RpcException;
        const errPayload = rpcError.getError();
        expect(errPayload).toEqual(
          expect.objectContaining({
            status: 'error',
            code: 404,
            message: 'Procedimiento médico no encontrado',
          })
        );
      }
    });
  });

  describe('createProfessional', () => {
    const createDto = {
      cedula: '12345678',
      nombres: 'Carlos',
      apellidos: 'Pérez',
      email: 'carlos.perez@clinica.com',
      profesion: 'Médico Estético',
      procedimientosRelacionados: ['PROC-EST-001'],
      horarioTrabajo: {
        diasLaborales: ['Lunes', 'Martes'],
        horaInicio: '08:00',
        horaFin: '17:00',
      },
    };

    it('debe crear un profesional y sincronizar procedimientos', async () => {
      vi.spyOn(repository, 'findProfessionalByCedula').mockResolvedValue(null);
      vi.spyOn(repository, 'createProfessional').mockResolvedValue({
        ...createDto,
        isActive: true,
        horariosExcepcionales: [],
      } as unknown as ActiveProfessionalDocument);

      const result = await service.createProfessional(
        createDto as unknown as CreateProfessionalDto
      );

      expect(result.cedula).toBe('12345678');
      expect(repository.findProfessionalByCedula).toHaveBeenCalledWith('12345678');
      expect(repository.createProfessional).toHaveBeenCalled();
      expect(repository.addDoctorToProcedures).toHaveBeenCalledWith(
        ['PROC-EST-001'],
        '12345678',
        mockSession
      );
      expect(mockSession.commitTransaction).toHaveBeenCalled();
    });

    it('debe lanzar RpcException 409 si la cédula ya existe', async () => {
      vi.spyOn(repository, 'findProfessionalByCedula').mockResolvedValue({
        cedula: '12345678',
      } as unknown as ActiveProfessionalDocument);

      await expect(
        service.createProfessional(createDto as unknown as CreateProfessionalDto)
      ).rejects.toThrow(RpcException);
    });
  });

  describe('updateProfessional', () => {
    const existingDoctor = {
      cedula: '12345678',
      nombres: 'Carlos',
      apellidos: 'Pérez',
      procedimientosRelacionados: ['PROC-EST-001', 'PROC-EST-002'],
    };

    it('debe sincronizar bidireccionalmente al actualizar procedimientos (pull y addToSet)', async () => {
      vi.spyOn(repository, 'findProfessionalByCedula').mockResolvedValue(
        existingDoctor as unknown as ActiveProfessionalDocument
      );
      vi.spyOn(repository, 'updateProfessional').mockResolvedValue({
        ...existingDoctor,
        procedimientosRelacionados: ['PROC-EST-002', 'PROC-EST-003'],
      } as unknown as ActiveProfessionalDocument);

      const result = await service.updateProfessional('12345678', {
        procedimientosRelacionados: ['PROC-EST-002', 'PROC-EST-003'],
      });

      expect(repository.pullDoctorFromProcedures).toHaveBeenCalledWith(
        ['PROC-EST-001'],
        '12345678',
        mockSession
      );
      expect(repository.addDoctorToProcedures).toHaveBeenCalledWith(
        ['PROC-EST-003'],
        '12345678',
        mockSession
      );
      expect(mockSession.commitTransaction).toHaveBeenCalled();
      expect(result.cedula).toBe('12345678');
    });

    it('debe lanzar RpcException 404 si el profesional no existe', async () => {
      vi.spyOn(repository, 'findProfessionalByCedula').mockResolvedValue(null);

      await expect(
        service.updateProfessional('INEXISTENTE', { nombres: 'Nuevo' })
      ).rejects.toThrow(RpcException);
      expect(mockSession.abortTransaction).toHaveBeenCalled();
    });
  });

  describe('softDeleteProfessional', () => {
    it('debe desactivar al profesional cambiando isActive a false', async () => {
      vi.spyOn(repository, 'findProfessionalByCedula').mockResolvedValue({
        cedula: '12345678',
        isActive: true,
      } as unknown as ActiveProfessionalDocument);
      vi.spyOn(repository, 'updateProfessional').mockResolvedValue({
        cedula: '12345678',
        isActive: false,
      } as unknown as ActiveProfessionalDocument);

      const result = await service.softDeleteProfessional('12345678');

      expect(result.success).toBe(true);
      expect(result.isActive).toBe(false);
      expect(repository.updateProfessional).toHaveBeenCalledWith('12345678', {
        isActive: false,
      });
    });

    it('debe lanzar RpcException 404 si el profesional no existe', async () => {
      vi.spyOn(repository, 'findProfessionalByCedula').mockResolvedValue(null);

      await expect(service.softDeleteProfessional('INEXISTENTE')).rejects.toThrow(
        RpcException
      );
    });
  });

  describe('updateScheduleExceptions', () => {
    it('debe guardar excepciones de horario para el profesional', async () => {
      const exceptions = [
        {
          fecha: '2026-11-01',
          horaInicio: '08:00',
          horaFin: '12:00',
          tipo: 'EXTRA_SHIFT' as const,
        },
      ];

      vi.spyOn(repository, 'findProfessionalByCedula').mockResolvedValue({
        cedula: '12345678',
      } as unknown as ActiveProfessionalDocument);
      vi.spyOn(repository, 'updateProfessional').mockResolvedValue({
        cedula: '12345678',
        horariosExcepcionales: exceptions,
      } as unknown as ActiveProfessionalDocument);

      const result = await service.updateScheduleExceptions(
        '12345678',
        exceptions
      );

      expect(result.horariosExcepcionales).toEqual(exceptions);
      expect(repository.updateProfessional).toHaveBeenCalledWith('12345678', {
        horariosExcepcionales: exceptions,
      });
    });
  });

  describe('createProcedure', () => {
    const createDto = {
      nombreProcedimiento: 'Rinomodelación con Ácido Hialurónico',
      valorStandar: 950000,
      duracionStandar: 50,
      laboratorios: [
        {
          nombreLaboratorio: 'Juvederm',
          precio: 450000,
          medidaPorUnidad: '1 vial',
        },
      ],
    };

    it('debe crear un procedimiento con id seguro generado por el contador atómico', async () => {
      vi.spyOn(repository, 'findByNameNormalized').mockResolvedValue(null);
      vi.spyOn(repository, 'getNextProcedureId').mockResolvedValue('PROC-EST-006');
      vi.spyOn(repository, 'createProcedure').mockResolvedValue({
        ...createDto,
        idProcedimiento: 'PROC-EST-006',
        isActive: true,
        medicosRelacionados: [],
      } as unknown as ProcedureDocument);

      const result = await service.createProcedure(createDto);

      expect(result.idProcedimiento).toBe('PROC-EST-006');
      expect(result.nombreProcedimiento).toBe(createDto.nombreProcedimiento);
      expect(result.isActive).toBe(true);
      expect(repository.findByNameNormalized).toHaveBeenCalledWith(
        createDto.nombreProcedimiento
      );
      expect(repository.getNextProcedureId).toHaveBeenCalled();
      expect(repository.createProcedure).toHaveBeenCalled();
    });

    it('debe lanzar RpcException 409 si ya existe un procedimiento activo con el mismo nombre', async () => {
      vi.spyOn(repository, 'findByNameNormalized').mockResolvedValue({
        idProcedimiento: 'PROC-EST-001',
        nombreProcedimiento: createDto.nombreProcedimiento,
        isActive: true,
      } as unknown as ProcedureDocument);

      await expect(service.createProcedure(createDto)).rejects.toThrow(RpcException);
    });

    it('debe lanzar RpcException 409 si existe un procedimiento inactivo con el mismo nombre indicando que se puede reactivar', async () => {
      vi.spyOn(repository, 'findByNameNormalized').mockResolvedValue({
        idProcedimiento: 'PROC-EST-001',
        nombreProcedimiento: createDto.nombreProcedimiento,
        isActive: false,
      } as unknown as ProcedureDocument);

      await expect(service.createProcedure(createDto)).rejects.toThrow(RpcException);
    });
  });

  describe('updateProcedure', () => {
    const updateDto = {
      nombreProcedimiento: 'Nombre Editado',
      valorStandar: 900000,
    };

    it('debe actualizar el procedimiento correctamente', async () => {
      vi.spyOn(repository, 'findById').mockResolvedValue({
        idProcedimiento: 'PROC-EST-001',
        nombreProcedimiento: 'Nombre Anterior',
        valorStandar: 850000,
        duracionStandar: 45,
        medicosRelacionados: [],
        isActive: true,
      } as unknown as IProcedure);
      vi.spyOn(repository, 'findByNameNormalized').mockResolvedValue(null);
      vi.spyOn(repository, 'updateProcedure').mockResolvedValue({
        idProcedimiento: 'PROC-EST-001',
        nombreProcedimiento: 'Nombre Editado',
        valorStandar: 900000,
        duracionStandar: 45,
        medicosRelacionados: [],
        isActive: true,
      } as unknown as IProcedure);

      const result = await service.updateProcedure('PROC-EST-001', updateDto);

      expect(result.nombreProcedimiento).toBe('Nombre Editado');
      expect(repository.updateProcedure).toHaveBeenCalledWith(
        'PROC-EST-001',
        expect.objectContaining({ nombreProcedimiento: 'Nombre Editado' })
      );
    });

    it('debe lanzar RpcException 404 si el procedimiento a actualizar no existe', async () => {
      vi.spyOn(repository, 'findById').mockResolvedValue(null);

      await expect(
        service.updateProcedure('PROC-INEXISTENTE', updateDto)
      ).rejects.toThrow(RpcException);
    });

    it('debe lanzar RpcException 409 si el nuevo nombre entra en conflicto con otro procedimiento', async () => {
      vi.spyOn(repository, 'findById').mockResolvedValue({
        idProcedimiento: 'PROC-EST-001',
        nombreProcedimiento: 'Nombre Anterior',
      } as unknown as IProcedure);
      vi.spyOn(repository, 'findByNameNormalized').mockResolvedValue({
        idProcedimiento: 'PROC-EST-002',
        nombreProcedimiento: 'Nombre Editado',
      } as unknown as ProcedureDocument);

      await expect(
        service.updateProcedure('PROC-EST-001', updateDto)
      ).rejects.toThrow(RpcException);
    });
  });

  describe('softDeleteProcedure', () => {
    it('debe desactivar el procedimiento si no tiene médicos asignados (matchedCount > 0)', async () => {
      vi.spyOn(repository, 'softDeleteIfFree').mockResolvedValue(1);

      const result = await service.softDeleteProcedure('PROC-EST-001');

      expect(result.success).toBe(true);
      expect(result.isActive).toBe(false);
      expect(repository.softDeleteIfFree).toHaveBeenCalledWith('PROC-EST-001');
    });

    it('debe lanzar RpcException 404 si softDeleteIfFree retorna 0 y el procedimiento no existe', async () => {
      vi.spyOn(repository, 'softDeleteIfFree').mockResolvedValue(0);
      vi.spyOn(repository, 'findById').mockResolvedValue(null);

      await expect(
        service.softDeleteProcedure('PROC-INEXISTENTE')
      ).rejects.toThrow(RpcException);
    });

    it('debe lanzar RpcException 409 si softDeleteIfFree retorna 0 porque tiene médicos relacionados', async () => {
      vi.spyOn(repository, 'softDeleteIfFree').mockResolvedValue(0);
      vi.spyOn(repository, 'findById').mockResolvedValue({
        idProcedimiento: 'PROC-EST-001',
        medicosRelacionados: ['12345678'],
        isActive: true,
      } as unknown as IProcedure);

      try {
        await service.softDeleteProcedure('PROC-EST-001');
        expect.unreachable('Se esperaba RpcException');
      } catch (error) {
        expect(error).toBeInstanceOf(RpcException);
        const errPayload = (error as RpcException).getError() as { code: number };
        expect(errPayload.code).toBe(409);
      }
    });

    it('debe responder de forma idempotente con éxito si el procedimiento ya estaba inactivo y sin médicos', async () => {
      vi.spyOn(repository, 'softDeleteIfFree').mockResolvedValue(0);
      vi.spyOn(repository, 'findById').mockResolvedValue({
        idProcedimiento: 'PROC-EST-001',
        medicosRelacionados: [],
        isActive: false,
      } as unknown as IProcedure);

      const result = await service.softDeleteProcedure('PROC-EST-001');

      expect(result.success).toBe(true);
      expect(result.isActive).toBe(false);
      expect(result.message).toContain('ya se encontraba inactivo');
    });
  });

  describe('getAllDoctors / findAllDoctors', () => {
    it('debe delegar la búsqueda al repositorio pasando el filtro de categoría', async () => {
      const mockDoctors = [
        {
          cedula: '12345678',
          nombres: 'Carlos',
          apellidos: 'Pérez',
          specialtyCategory: {
            categoryId: 'cat-01',
            name: 'Medicina Estética',
            slug: 'medicina-estetica',
          },
        },
      ];
      vi.spyOn(repository, 'findAllDoctors').mockResolvedValue(mockDoctors as never);

      const result = await service.getAllDoctors({ categorySlug: 'medicina-estetica' });

      expect(result).toEqual(mockDoctors);
      expect(repository.findAllDoctors).toHaveBeenCalledWith({
        categorySlug: 'medicina-estetica',
      });
    });

    it('debe soportar la invocación mediante findAllDoctors', async () => {
      vi.spyOn(repository, 'findAllDoctors').mockResolvedValue([] as never);

      const result = await service.findAllDoctors({ includeInactive: true });

      expect(result).toEqual([]);
      expect(repository.findAllDoctors).toHaveBeenCalledWith({ includeInactive: true });
    });
  });

  describe('getAllCategories', () => {
    it('debe delegar la consulta de categorías al repositorio', async () => {
      const mockCategories = [
        {
          categoryId: 'cat-01',
          name: 'Medicina Estética',
          slug: 'medicina-estetica',
          isActive: true,
        },
      ];
      vi.spyOn(repository, 'findAllCategories').mockResolvedValue(mockCategories as never);

      const result = await service.getAllCategories(true);

      expect(result).toEqual(mockCategories);
      expect(repository.findAllCategories).toHaveBeenCalledWith(true);
    });
  });

  describe('googleExchange', () => {
    it('debe retornar isRegistered: false con prefill para un usuario nuevo', async () => {
      vi.spyOn(repository, 'findUserByEmail').mockResolvedValue(null);

      const result = await service.googleExchange({
        email: 'nuevo@clinica.com',
        given_name: 'Ana',
        family_name: 'Gómez',
        picture: 'https://lh3.googleusercontent.com/avatar.jpg',
        refreshToken: 'rt-google-123',
      });

      expect(result.isRegistered).toBe(false);
      expect(result.prefill?.email).toBe('nuevo@clinica.com');
      expect(result.prefill?.nombres).toBe('Ana');
      expect(result.invitation?.isInvited).toBe(false);
      expect(result.refreshToken).toBe('rt-google-123');
    });

    it('debe detectar si el usuario nuevo tenía una invitación previa (status: INVITED)', async () => {
      vi.spyOn(repository, 'findUserByEmail').mockResolvedValue({
        email: 'invitado@clinica.com',
        status: 'INVITED',
        consultorioId: 'consultorio-042',
        nombre_consultorio: 'Clínica Láser',
      } as never);

      const result = await service.googleExchange({
        email: 'invitado@clinica.com',
        given_name: 'Dr. Invitado',
        family_name: 'Pérez',
      });

      expect(result.isRegistered).toBe(false);
      expect(result.invitation?.isInvited).toBe(true);
      expect(result.invitation?.consultorioId).toBe('consultorio-042');
      expect(result.invitation?.nombre_consultorio).toBe('Clínica Láser');
    });

    it('debe retornar sesión completa para usuario con status: ACTIVE y actualizar refreshToken', async () => {
      vi.spyOn(repository, 'findUserByEmail').mockResolvedValue({
        email: 'activo@clinica.com',
        cedula: '1098765432',
        nombre_completo: 'Carlos Pérez',
        nombres: 'Carlos',
        apellidos: 'Pérez',
        consultorioId: 'consultorio-001',
        nombre_consultorio: 'Clínica Sanitas',
        rol: 'Super_Admin',
        customPermissions: [],
        isCalendarLinked: false,
        status: 'ACTIVE',
      } as never);

      vi.spyOn(repository, 'updateUserByEmail').mockResolvedValue({
        email: 'activo@clinica.com',
        cedula: '1098765432',
        nombre_completo: 'Carlos Pérez',
        nombres: 'Carlos',
        apellidos: 'Pérez',
        consultorioId: 'consultorio-001',
        nombre_consultorio: 'Clínica Sanitas',
        rol: 'Super_Admin',
        customPermissions: [],
        isCalendarLinked: true,
        status: 'ACTIVE',
      } as never);

      const result = await service.googleExchange({
        email: 'activo@clinica.com',
        given_name: 'Carlos',
        family_name: 'Pérez',
        refreshToken: 'rt-new-token',
      });

      expect(result.isRegistered).toBe(true);
      expect(result.user?.email).toBe('activo@clinica.com');
      expect(result.workspace?.consultorioId).toBe('consultorio-001');
      expect(repository.updateUserByEmail).toHaveBeenCalled();
    });
  });

  describe('completeRegistration', () => {
    const validDto = {
      onboardingToken: 'token-test',
      cedula: '1234567890',
      nombres: 'Mariana',
      apellidos: 'Ríos',
      celular: '3001234567',
      profesion: 'Médico Dermatólogo',
      nombre_consultorio: 'DermoSalud IPS',
      horarioTrabajo: {
        diasLaborales: ['Lunes', 'Martes'],
        horaInicio: '08:00',
        horaFin: '17:00',
      },
      correo_afiliados: ['afiliado1@clinica.com'],
    };

    it('debe lanzar RpcException 409 si un correo afiliado ya pertenece a un consultorio activo', async () => {
      vi.spyOn(repository, 'findUsersByEmails').mockResolvedValue([
        {
          email: 'afiliado1@clinica.com',
          status: 'ACTIVE',
          nombre_consultorio: 'Clínica Rival',
        } as never,
      ]);

      await expect(
        service.completeRegistration({
          dto: validDto as never,
          googleProfile: { email: 'mariana@dermo.com' },
        })
      ).rejects.toThrow(RpcException);
    });

    it('debe registrar exitosamente un Super_Admin con transacción ACID, consultorio y perfil', async () => {
      vi.spyOn(repository, 'findUsersByEmails').mockResolvedValue([]);
      vi.spyOn(repository, 'findUserByEmail').mockResolvedValue(null);
      vi.spyOn(repository, 'getNextConsultorioId').mockResolvedValue('consultorio-001');
      vi.spyOn(repository, 'findProfessionalByCedula').mockResolvedValue(null);
      vi.spyOn(repository, 'createProfessional').mockResolvedValue({} as never);

      const result = await service.completeRegistration({
        dto: validDto as never,
        googleProfile: {
          email: 'mariana@dermo.com',
          avatarUrl: 'https://avatar.png',
          refreshToken: 'rt-google-secret',
        },
      });

      expect(result.user.email).toBe('mariana@dermo.com');
      expect(result.user.rol).toBe('Super_Admin');
      expect(result.workspace.consultorioId).toBe('consultorio-001');
      expect(repository.upsertUserByEmail).toHaveBeenCalled();
      expect(repository.createProfessional).toHaveBeenCalled();
      expect(repository.preCreateAffiliates).toHaveBeenCalledWith(
        [
          {
            email: 'afiliado1@clinica.com',
            consultorioId: 'consultorio-001',
            nombre_consultorio: 'DermoSalud IPS',
          },
        ],
        expect.anything()
      );
    });
  });

  describe('markCalendarAsUnlinked', () => {
    it('debe marcar el calendario como desvinculado mediante el repositorio', async () => {
      const result = await service.markCalendarAsUnlinked('doctor@clinica.com');
      expect(result.updated).toBe(true);
      expect(repository.markCalendarUnlinked).toHaveBeenCalledWith('doctor@clinica.com');
    });
  });

  describe('updateCalendarToken', () => {
    it('debe actualizar el token cifrado y marcar isCalendarLinked: true para usuario activo', async () => {
      vi.spyOn(repository, 'findUserByEmail').mockResolvedValue({
        email: 'doc@clinica.com',
        status: 'ACTIVE',
        nombre_completo: 'Dr. Test',
        consultorioId: 'consultorio-001',
        nombre_consultorio: 'Consultorio A',
        rol: 'Super_Admin',
      } as never);
      vi.spyOn(repository, 'updateUserByEmail').mockResolvedValue({
        email: 'doc@clinica.com',
        status: 'ACTIVE',
        nombre_completo: 'Dr. Test',
        consultorioId: 'consultorio-001',
        nombre_consultorio: 'Consultorio A',
        rol: 'Super_Admin',
        isCalendarLinked: true,
      } as never);

      const result = await service.updateCalendarToken({
        email: 'doc@clinica.com',
        refreshToken: 'rt-new-secret',
      });

      expect(result.isCalendarLinked).toBe(true);
      expect(result.user.email).toBe('doc@clinica.com');
      expect(repository.updateUserByEmail).toHaveBeenCalledWith(
        'doc@clinica.com',
        expect.objectContaining({ isCalendarLinked: true })
      );
    });

    it('debe lanzar RpcException si el usuario no existe o no está activo', async () => {
      vi.spyOn(repository, 'findUserByEmail').mockResolvedValue(null);

      await expect(
        service.updateCalendarToken({
          email: 'inexistente@clinica.com',
          refreshToken: 'rt',
        })
      ).rejects.toThrow(RpcException);
    });
  });

  describe('getSession', () => {
    it('debe retornar datos vigentes de usuario y workspace', async () => {
      vi.spyOn(repository, 'findUserByEmail').mockResolvedValue({
        email: 'doc@clinica.com',
        status: 'ACTIVE',
        nombre_completo: 'Dr. Test',
        consultorioId: 'consultorio-001',
        nombre_consultorio: 'Consultorio A',
        rol: 'Super_Admin',
        isCalendarLinked: false,
      } as never);
      vi.spyOn(repository, 'countUsersByConsultorio').mockResolvedValue(2);

      const result = await service.getSession('doc@clinica.com');

      expect(result.user.email).toBe('doc@clinica.com');
      expect(result.user.isCalendarLinked).toBe(false);
      expect(result.workspace.hasAffiliates).toBe(true);
    });

    it('debe lanzar RpcException si el usuario no está activo', async () => {
      vi.spyOn(repository, 'findUserByEmail').mockResolvedValue(null);

      await expect(service.getSession('nadie@clinica.com')).rejects.toThrow(RpcException);
    });
  });
});

