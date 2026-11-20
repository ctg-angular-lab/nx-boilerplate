import { Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection } from 'mongoose';
import { RpcException } from '@nestjs/microservices';
import {
  IActiveProfessional,
  IProcedure,
  IProfessionalSummary,
  IAreaCode,
  IExceptionSchedule,
  IProcedureSoftDeleteResponse,
  IGetDoctorsQueryRequest,
  IMedicalCategory,
  IAuthUser,
  IAuthWorkspace,
  IGooglePreFillProfile,
  IGoogleInvitationContext,
  UserRole,
} from '@nx-boilerplate/api-interfaces';
import {
  CreateProcedureDto,
  CreateProfessionalDto,
  UpdateProcedureDto,
  UpdateProfessionalDto,
  CompleteRegistrationDto,
} from '@nx-boilerplate/shared-dtos';
import { ProceduresRepository } from '../repositories/procedures.repository';
import { ActiveProfessionalDocument } from '../schemas/active-professional.schema';
import { TokenEncryptionUtil } from '../utils/token-encryption.util';

@Injectable()
export class ProceduresDomainService {
  constructor(
    private readonly proceduresRepository: ProceduresRepository,
    @InjectConnection() private readonly connection: Connection,
    private readonly tokenEncryptionUtil: TokenEncryptionUtil
  ) {}

  async getAll(
    includeInactive = false,
    consultorioId?: string
  ): Promise<IProcedure[]> {
    return this.proceduresRepository.findAll(includeInactive, consultorioId);
  }

  async createProcedure(dto: CreateProcedureDto): Promise<IProcedure> {
    const existing = await this.proceduresRepository.findByNameNormalized(
      dto.nombreProcedimiento
    );

    if (existing) {
      if (existing.isActive !== false) {
        throw new RpcException({
          status: 'error',
          code: 409,
          message: `Ya existe un procedimiento activo con el nombre "${dto.nombreProcedimiento}"`,
          timestamp: new Date().toISOString(),
        });
      }

      throw new RpcException({
        status: 'error',
        code: 409,
        message: `Existe un procedimiento inactivo con el nombre "${dto.nombreProcedimiento}". Puede reactivarlo en lugar de crearlo.`,
        timestamp: new Date().toISOString(),
      });
    }

    const idProcedimiento =
      await this.proceduresRepository.getNextProcedureId();

    const created = await this.proceduresRepository.createProcedure({
      idProcedimiento,
      nombreProcedimiento: dto.nombreProcedimiento.trim(),
      valorStandar: dto.valorStandar,
      duracionStandar: dto.duracionStandar,
      laboratorios: dto.laboratorios || [],
      isActive: true,
      medicosRelacionados: [],
      consultorioId: dto.consultorioId || 'consultorio-default',
    });

    return {
      idProcedimiento: created.idProcedimiento,
      nombreProcedimiento: created.nombreProcedimiento,
      valorStandar: created.valorStandar,
      duracionStandar: created.duracionStandar,
      medicosRelacionados: created.medicosRelacionados || [],
      isActive: created.isActive,
      laboratorios: created.laboratorios || [],
    };
  }

  async updateProcedure(
    idProcedimiento: string,
    dto: UpdateProcedureDto
  ): Promise<IProcedure> {
    const current = await this.proceduresRepository.findById(idProcedimiento);

    if (!current) {
      throw new RpcException({
        status: 'error',
        code: 404,
        message: `Procedimiento médico con identificador ${idProcedimiento} no encontrado`,
        timestamp: new Date().toISOString(),
      });
    }

    if (
      dto.nombreProcedimiento &&
      dto.nombreProcedimiento.trim().toLowerCase() !==
        current.nombreProcedimiento.trim().toLowerCase()
    ) {
      const homonym = await this.proceduresRepository.findByNameNormalized(
        dto.nombreProcedimiento,
        idProcedimiento
      );

      if (homonym) {
        throw new RpcException({
          status: 'error',
          code: 409,
          message: `Ya existe otro procedimiento con el nombre "${dto.nombreProcedimiento}"`,
          timestamp: new Date().toISOString(),
        });
      }
    }

    const updatePayload = {
      ...dto,
      ...(dto.nombreProcedimiento
        ? { nombreProcedimiento: dto.nombreProcedimiento.trim() }
        : {}),
    };

    const updated = await this.proceduresRepository.updateProcedure(
      idProcedimiento,
      updatePayload
    );

    if (!updated) {
      throw new RpcException({
        status: 'error',
        code: 404,
        message: `No fue posible actualizar el procedimiento médico con identificador ${idProcedimiento}`,
        timestamp: new Date().toISOString(),
      });
    }

    return updated;
  }

  async softDeleteProcedure(
    idProcedimiento: string
  ): Promise<IProcedureSoftDeleteResponse> {
    const matchedCount =
      await this.proceduresRepository.softDeleteIfFree(idProcedimiento);

    if (matchedCount === 0) {
      const procedure =
        await this.proceduresRepository.findById(idProcedimiento);

      if (!procedure) {
        throw new RpcException({
          status: 'error',
          code: 404,
          message: `Procedimiento médico con identificador ${idProcedimiento} no encontrado`,
          timestamp: new Date().toISOString(),
        });
      }

      if (
        procedure.medicosRelacionados &&
        procedure.medicosRelacionados.length > 0
      ) {
        throw new RpcException({
          status: 'error',
          code: 409,
          message: `No es posible desactivar este procedimiento porque está asignado a ${procedure.medicosRelacionados.length} profesional(es) médico(s)`,
          timestamp: new Date().toISOString(),
        });
      }

      return {
        success: true,
        message: `El procedimiento médico ${idProcedimiento} ya se encontraba inactivo`,
        idProcedimiento,
        isActive: false,
      };
    }

    return {
      success: true,
      message: `Procedimiento médico ${idProcedimiento} desactivado correctamente`,
      idProcedimiento,
      isActive: false,
    };
  }

  async getById(idProcedimiento: string): Promise<IProcedure> {
    const procedure = await this.proceduresRepository.findById(idProcedimiento);

    if (!procedure) {
      throw new RpcException({
        status: 'error',
        code: 404,
        message: 'Procedimiento médico no encontrado',
        timestamp: new Date().toISOString(),
      });
    }

    return procedure;
  }

  async getByDoctor(doctorCedula: string): Promise<IProcedure[]> {
    return this.proceduresRepository.findByDoctor(doctorCedula);
  }

  async getDoctorsByProcedureId(
    idProcedimiento: string
  ): Promise<IProfessionalSummary[]> {
    const procedure = await this.getById(idProcedimiento);

    if (
      !procedure.medicosRelacionados ||
      procedure.medicosRelacionados.length === 0
    ) {
      return [];
    }

    const doctors = await this.proceduresRepository.findDoctorsByCedulas(
      procedure.medicosRelacionados
    );

    return doctors.map((doc) => ({
      cedula: doc.cedula,
      nombres: doc.nombres,
      apellidos: doc.apellidos,
      email: doc.email,
      profesion: doc.profesion,
      specialtyCategory: doc.specialtyCategory,
      actoAdministrativo: doc.actoAdministrativo,
      horarioTrabajo: doc.horarioTrabajo,
    }));
  }

  async getAllDoctors(
    filter?: IGetDoctorsQueryRequest | boolean
  ): Promise<IActiveProfessional[]> {
    return this.proceduresRepository.findAllDoctors(filter);
  }

  async findAllDoctors(
    filter?: IGetDoctorsQueryRequest | boolean
  ): Promise<IActiveProfessional[]> {
    return this.getAllDoctors(filter);
  }

  async findAll(
    filter?: IGetDoctorsQueryRequest | boolean
  ): Promise<IActiveProfessional[]> {
    return this.getAllDoctors(filter);
  }

  async getAllCategories(onlyActive = true): Promise<IMedicalCategory[]> {
    return this.proceduresRepository.findAllCategories(onlyActive);
  }

  async getAllAreaCodes(): Promise<IAreaCode[]> {
    return this.proceduresRepository.findAllAreaCodes();
  }

  async createProfessional(
    dto: CreateProfessionalDto
  ): Promise<ActiveProfessionalDocument> {
    const existing = await this.proceduresRepository.findProfessionalByCedula(
      dto.cedula
    );

    if (existing) {
      throw new RpcException({
        status: 'error',
        code: 409,
        message: `El profesional con cédula ${dto.cedula} ya se encuentra registrado`,
        timestamp: new Date().toISOString(),
      });
    }

    const session = await this.connection.startSession();
    session.startTransaction();

    try {
      const created = await this.proceduresRepository.createProfessional(
        {
          ...dto,
          isActive: true,
          horariosExcepcionales: [],
        },
        session
      );

      if (
        dto.procedimientosRelacionados &&
        dto.procedimientosRelacionados.length > 0
      ) {
        await this.proceduresRepository.addDoctorToProcedures(
          dto.procedimientosRelacionados,
          dto.cedula,
          session
        );
      }

      await session.commitTransaction();
      return created;
    } catch (error) {
      await session.abortTransaction();
      if (error instanceof RpcException) throw error;
      throw new RpcException({
        status: 'error',
        code: 500,
        message: `Error al crear el profesional: ${(error as Error).message}`,
        timestamp: new Date().toISOString(),
      });
    } finally {
      session.endSession();
    }
  }

  async updateProfessional(
    cedula: string,
    dto: UpdateProfessionalDto
  ): Promise<ActiveProfessionalDocument> {
    const session = await this.connection.startSession();
    session.startTransaction();

    try {
      const currentDoctor =
        await this.proceduresRepository.findProfessionalByCedula(
          cedula,
          session
        );

      if (!currentDoctor) {
        throw new RpcException({
          status: 'error',
          code: 404,
          message: `Profesional con cédula ${cedula} no encontrado`,
          timestamp: new Date().toISOString(),
        });
      }

      // Sincronización bidireccional si se actualizan los procedimientos
      if (dto.procedimientosRelacionados !== undefined) {
        const oldProcedures = currentDoctor.procedimientosRelacionados || [];
        const newProcedures = dto.procedimientosRelacionados;

        const removed = oldProcedures.filter((id) => !newProcedures.includes(id));
        const added = newProcedures.filter((id) => !oldProcedures.includes(id));

        if (removed.length > 0) {
          await this.proceduresRepository.pullDoctorFromProcedures(
            removed,
            cedula,
            session
          );
        }

        if (added.length > 0) {
          await this.proceduresRepository.addDoctorToProcedures(
            added,
            cedula,
            session
          );
        }
      }

      const updated = await this.proceduresRepository.updateProfessional(
        cedula,
        dto,
        session
      );

      if (!updated) {
        throw new RpcException({
          status: 'error',
          code: 404,
          message: `No fue posible actualizar el profesional con cédula ${cedula}`,
          timestamp: new Date().toISOString(),
        });
      }

      await session.commitTransaction();
      return updated;
    } catch (error) {
      await session.abortTransaction();
      if (error instanceof RpcException) throw error;
      throw new RpcException({
        status: 'error',
        code: 500,
        message: `Error al actualizar profesional: ${(error as Error).message}`,
        timestamp: new Date().toISOString(),
      });
    } finally {
      session.endSession();
    }
  }

  async softDeleteProfessional(cedula: string): Promise<{
    success: boolean;
    message: string;
    cedula: string;
    isActive: boolean;
  }> {
    const professional =
      await this.proceduresRepository.findProfessionalByCedula(cedula);

    if (!professional) {
      throw new RpcException({
        status: 'error',
        code: 404,
        message: `Profesional con cédula ${cedula} no encontrado`,
        timestamp: new Date().toISOString(),
      });
    }

    await this.proceduresRepository.updateProfessional(cedula, {
      isActive: false,
    });

    return {
      success: true,
      message: `Profesional ${cedula} desactivado correctamente`,
      cedula,
      isActive: false,
    };
  }

  async updateScheduleExceptions(
    cedula: string,
    exceptions: IExceptionSchedule[]
  ): Promise<ActiveProfessionalDocument> {
    const professional =
      await this.proceduresRepository.findProfessionalByCedula(cedula);

    if (!professional) {
      throw new RpcException({
        status: 'error',
        code: 404,
        message: `Profesional con cédula ${cedula} no encontrado`,
        timestamp: new Date().toISOString(),
      });
    }

    const updated = await this.proceduresRepository.updateProfessional(cedula, {
      horariosExcepcionales: exceptions,
    });

    if (!updated) {
      throw new RpcException({
        status: 'error',
        code: 404,
        message: `Error al guardar excepciones de horario para el profesional con cédula ${cedula}`,
        timestamp: new Date().toISOString(),
      });
    }

    return updated;
  }

  /**
   * Marca el calendario de un usuario como desvinculado (token revocado por Google).
   * Idempotente: si el usuario no existe o ya estaba desvinculado no lanza error.
   */
  async markCalendarAsUnlinked(email: string): Promise<{ updated: boolean }> {
    const updated = await this.proceduresRepository.markCalendarUnlinked(email);
    return { updated };
  }

  /**
   * Re-vincula el calendario: cifra (AES-256-GCM) y persiste el nuevo refresh token.
   */
  async updateCalendarToken(payload: {
    email: string;
    refreshToken: string;
  }): Promise<{ isCalendarLinked: boolean; user: IAuthUser }> {
    const email = payload.email.trim().toLowerCase();
    const existing = await this.proceduresRepository.findUserByEmail(email);

    if (!existing || existing.status !== 'ACTIVE') {
      throw new RpcException({
        status: 'error',
        code: 404,
        message: 'No existe un usuario activo para re-vincular el calendario',
        timestamp: new Date().toISOString(),
      });
    }

    const updated = await this.proceduresRepository.updateUserByEmail(email, {
      encryptedRefreshToken: this.tokenEncryptionUtil.encrypt(
        payload.refreshToken
      ),
      isCalendarLinked: true,
    });
    const doc = updated ?? existing;

    return {
      isCalendarLinked: true,
      user: {
        email: doc.email,
        cedula: doc.cedula,
        nombre_completo: doc.nombre_completo,
        nombres: doc.nombres,
        apellidos: doc.apellidos,
        celular: doc.celular,
        avatarUrl: doc.avatarUrl,
        consultorioId: doc.consultorioId,
        nombre_consultorio: doc.nombre_consultorio,
        rol: doc.rol,
        customPermissions: doc.customPermissions || [],
        isCalendarLinked: true,
        status: doc.status,
      },
    };
  }

  /**
   * Devuelve el usuario y workspace vigentes (refresco ligero de sesión).
   */
  async getSession(email: string): Promise<{
    user: IAuthUser;
    workspace: IAuthWorkspace;
  }> {
    const doc = await this.proceduresRepository.findUserByEmail(email);
    if (!doc || doc.status !== 'ACTIVE') {
      throw new RpcException({
        status: 'error',
        code: 404,
        message: 'Sesión no encontrada para el usuario',
        timestamp: new Date().toISOString(),
      });
    }
    const totalUsers = await this.proceduresRepository.countUsersByConsultorio(
      doc.consultorioId
    );
    return {
      user: {
        email: doc.email,
        cedula: doc.cedula,
        nombre_completo: doc.nombre_completo,
        nombres: doc.nombres,
        apellidos: doc.apellidos,
        celular: doc.celular,
        avatarUrl: doc.avatarUrl,
        consultorioId: doc.consultorioId,
        nombre_consultorio: doc.nombre_consultorio,
        rol: doc.rol,
        customPermissions: doc.customPermissions || [],
        isCalendarLinked: doc.isCalendarLinked,
        status: doc.status,
      },
      workspace: {
        consultorioId: doc.consultorioId,
        nombre_consultorio: doc.nombre_consultorio,
        hasAffiliates: totalUsers > 1,
      },
    };
  }

  async googleExchange(payload: {
    email: string;
    given_name: string;
    family_name: string;
    picture?: string;
    refreshToken?: string;
  }): Promise<{
    isRegistered: boolean;
    user?: IAuthUser;
    workspace?: IAuthWorkspace;
    prefill?: IGooglePreFillProfile;
    invitation?: IGoogleInvitationContext;
    refreshToken?: string;
  }> {
    const email = payload.email.trim().toLowerCase();
    const existing = await this.proceduresRepository.findUserByEmail(email, true);

    if (existing && existing.status === 'ACTIVE') {
      const updateData: Record<string, unknown> = {};

      if (payload.refreshToken) {
        updateData['encryptedRefreshToken'] = this.tokenEncryptionUtil.encrypt(
          payload.refreshToken
        );
        updateData['isCalendarLinked'] = true;
      }

      if (payload.picture && payload.picture !== existing.avatarUrl) {
        updateData['avatarUrl'] = payload.picture;
      }

      let userDoc = existing;
      if (Object.keys(updateData).length > 0) {
        const updated = await this.proceduresRepository.updateUserByEmail(
          email,
          updateData
        );
        if (updated) {
          userDoc = updated;
        }
      }

      const user: IAuthUser = {
        email: userDoc.email,
        cedula: userDoc.cedula,
        nombre_completo: userDoc.nombre_completo,
        nombres: userDoc.nombres,
        apellidos: userDoc.apellidos,
        celular: userDoc.celular,
        avatarUrl: userDoc.avatarUrl,
        consultorioId: userDoc.consultorioId,
        nombre_consultorio: userDoc.nombre_consultorio,
        rol: userDoc.rol,
        customPermissions: userDoc.customPermissions || [],
        isCalendarLinked: userDoc.isCalendarLinked,
        status: userDoc.status,
      };

      const totalUsers =
        await this.proceduresRepository.countUsersByConsultorio(
          userDoc.consultorioId
        );

      const workspace: IAuthWorkspace = {
        consultorioId: userDoc.consultorioId,
        nombre_consultorio: userDoc.nombre_consultorio,
        hasAffiliates: totalUsers > 1,
      };

      return {
        isRegistered: true,
        user,
        workspace,
      };
    }

    return {
      isRegistered: false,
      prefill: {
        email,
        nombres: payload.given_name || '',
        apellidos: payload.family_name || '',
        avatarUrl: payload.picture,
      },
      invitation: {
        isInvited: existing?.status === 'INVITED',
        consultorioId: existing?.consultorioId,
        nombre_consultorio: existing?.nombre_consultorio,
      },
      refreshToken: payload.refreshToken,
    };
  }

  async completeRegistration(payload: {
    dto: CompleteRegistrationDto;
    googleProfile: {
      email: string;
      avatarUrl?: string;
      refreshToken?: string;
    };
  }): Promise<{
    user: IAuthUser;
    workspace: IAuthWorkspace;
  }> {
    const { dto, googleProfile } = payload;
    const email = googleProfile.email.trim().toLowerCase();

    // 1. Anti-colisión en correo_afiliados
    if (dto.correo_afiliados && dto.correo_afiliados.length > 0) {
      const normalizedAffiliates = dto.correo_afiliados.map((e) =>
        e.trim().toLowerCase()
      );
      const existingAffiliates =
        await this.proceduresRepository.findUsersByEmails(normalizedAffiliates);

      for (const affiliate of existingAffiliates) {
        if (affiliate.status === 'ACTIVE') {
          throw new RpcException({
            status: 'error',
            code: 409,
            message: `El correo "${affiliate.email}" ya pertenece a un consultorio activo ("${affiliate.nombre_consultorio}")`,
            timestamp: new Date().toISOString(),
          });
        }
      }
    }

    // 2. Comprobar registrante
    const existingRegistrant =
      await this.proceduresRepository.findUserByEmail(email);
    if (existingRegistrant && existingRegistrant.status === 'ACTIVE') {
      throw new RpcException({
        status: 'error',
        code: 409,
        message: `El usuario con correo "${email}" ya se encuentra registrado y activo`,
        timestamp: new Date().toISOString(),
      });
    }

    const isInvited = existingRegistrant?.status === 'INVITED';
    const rol: UserRole = isInvited
      ? dto.rol || 'Medico_Afiliado'
      : 'Super_Admin';

    // 3. Transacción ACID MongoDB
    const session = await this.connection.startSession();
    let createdUser: IAuthUser;
    let createdWorkspace: IAuthWorkspace;

    try {
      await session.withTransaction(async () => {
        let finalConsultorioId = '';
        let finalNombreConsultorio = '';

        if (isInvited && existingRegistrant) {
          finalConsultorioId = existingRegistrant.consultorioId;
          finalNombreConsultorio = existingRegistrant.nombre_consultorio;
        } else {
          finalConsultorioId =
            await this.proceduresRepository.getNextConsultorioId(session);
          finalNombreConsultorio =
            dto.nombre_consultorio?.trim() || finalConsultorioId;
        }

        const nombreCompleto = `${dto.nombres.trim()} ${dto.apellidos.trim()}`;
        let encryptedRefreshToken: string | undefined;

        if (googleProfile.refreshToken) {
          encryptedRefreshToken = this.tokenEncryptionUtil.encrypt(
            googleProfile.refreshToken
          );
        }

        const userDoc = await this.proceduresRepository.upsertUserByEmail(
          email,
          {
            email,
            cedula: dto.cedula.trim(),
            nombre_completo: nombreCompleto,
            nombres: dto.nombres.trim(),
            apellidos: dto.apellidos.trim(),
            celular: dto.celular.trim(),
            avatarUrl: googleProfile.avatarUrl,
            consultorioId: finalConsultorioId,
            nombre_consultorio: finalNombreConsultorio,
            rol,
            customPermissions: [],
            isCalendarLinked: !!encryptedRefreshToken,
            status: 'ACTIVE',
            ...(encryptedRefreshToken ? { encryptedRefreshToken } : {}),
          },
          session
        );

        // Si el rol es clínico, crear perfil en profesionalesActivos si no existe
        if (rol === 'Super_Admin' || rol === 'Medico_Afiliado') {
          const existingDoctor =
            await this.proceduresRepository.findProfessionalByCedula(
              dto.cedula.trim(),
              session
            );

          if (!existingDoctor) {
            await this.proceduresRepository.createProfessional(
              {
                cedula: dto.cedula.trim(),
                nombres: dto.nombres.trim(),
                apellidos: dto.apellidos.trim(),
                profesion: dto.profesion.trim(),
                specialtyCategory: dto.specialtyCategory,
                actoAdministrativo: dto.actoAdministrativo?.trim(),
                email,
                horarioTrabajo: dto.horarioTrabajo,
                consultorioId: finalConsultorioId,
                isActive: true,
                procedimientosRelacionados: [],
              },
              session
            );
          }
        }

        // Si no es invitado, pre-crear los afiliados en estado INVITED
        if (!isInvited && dto.correo_afiliados && dto.correo_afiliados.length > 0) {
          const affiliates = dto.correo_afiliados.map((affEmail) => ({
            email: affEmail.trim().toLowerCase(),
            consultorioId: finalConsultorioId,
            nombre_consultorio: finalNombreConsultorio,
          }));
          await this.proceduresRepository.preCreateAffiliates(affiliates, session);
        }

        createdUser = {
          email: userDoc.email,
          cedula: userDoc.cedula,
          nombre_completo: userDoc.nombre_completo,
          nombres: userDoc.nombres,
          apellidos: userDoc.apellidos,
          celular: userDoc.celular,
          avatarUrl: userDoc.avatarUrl,
          consultorioId: userDoc.consultorioId,
          nombre_consultorio: userDoc.nombre_consultorio,
          rol: userDoc.rol,
          customPermissions: userDoc.customPermissions || [],
          isCalendarLinked: userDoc.isCalendarLinked,
          status: userDoc.status,
        };

        const hasAffiliates = isInvited
          ? (await this.proceduresRepository.countUsersByConsultorio(
              finalConsultorioId,
              session
            )) > 1
          : Boolean(dto.correo_afiliados && dto.correo_afiliados.length > 0);

        createdWorkspace = {
          consultorioId: finalConsultorioId,
          nombre_consultorio: finalNombreConsultorio,
          hasAffiliates,
        };
      });
    } finally {
      await session.endSession();
    }

    return {
      user: createdUser!,
      workspace: createdWorkspace!,
    };
  }
}

