import { Injectable } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Connection, Model, ClientSession } from 'mongoose';
import {
  IActiveProfessional,
  IProcedure,
  IAreaCode,
  IGetDoctorsQueryRequest,
  IMedicalCategory,
} from '@nx-boilerplate/api-interfaces';
import { Procedure, ProcedureDocument } from '../schemas/procedure.schema';
import { AreaCode, AreaCodeDocument } from '../schemas/area-code.schema';
import { Counter, CounterDocument } from '../schemas/counter.schema';
import {
  ActiveProfessional,
  ActiveProfessionalDocument,
} from '../schemas/active-professional.schema';
import { Category, CategoryDocument } from '../schemas/category.schema';
import { AuthUser, AuthUserDocument } from '../schemas/auth-user.schema';

@Injectable()
export class ProceduresRepository {
  constructor(
    @InjectModel(Procedure.name)
    private readonly procedureModel: Model<ProcedureDocument>,
    @InjectModel(ActiveProfessional.name)
    private readonly professionalModel: Model<ActiveProfessionalDocument>,
    @InjectModel(AreaCode.name)
    private readonly areaCodeModel: Model<AreaCodeDocument>,
    @InjectModel(Counter.name)
    private readonly counterModel: Model<CounterDocument>,
    @InjectModel(Category.name)
    private readonly categoryModel: Model<CategoryDocument>,
    @InjectModel(AuthUser.name)
    private readonly authUserModel: Model<AuthUserDocument>,
    @InjectConnection()
    private readonly connection: Connection
  ) {}

  getConnection(): Connection {
    return this.connection;
  }

  async getNextProcedureId(): Promise<string> {
    const sequenceDocument = await this.counterModel.findByIdAndUpdate(
      'procedureId',
      { $inc: { sequence_value: 1 } },
      { new: true, upsert: true }
    );
    const paddedNumber = sequenceDocument.sequence_value
      .toString()
      .padStart(3, '0');
    return `PROC-EST-${paddedNumber}`;
  }

  async getNextConsultorioId(session?: ClientSession): Promise<string> {
    const sequenceDocument = await this.counterModel.findByIdAndUpdate(
      'consultorioId',
      { $inc: { sequence_value: 1 } },
      { new: true, upsert: true, session }
    );
    const paddedNumber = sequenceDocument.sequence_value
      .toString()
      .padStart(3, '0');
    return `consultorio-${paddedNumber}`;
  }

  async findUserByEmail(
    email: string,
    includeSecret = false
  ): Promise<AuthUserDocument | null> {
    const query = this.authUserModel.findOne({
      email: email.trim().toLowerCase(),
    });
    if (includeSecret) {
      query.select('+encryptedRefreshToken');
    }
    return query.exec();
  }

  async findUsersByEmails(emails: string[]): Promise<AuthUserDocument[]> {
    const normalized = emails.map((e) => e.trim().toLowerCase());
    return this.authUserModel.find({ email: { $in: normalized } }).exec();
  }

  async countUsersByConsultorio(
    consultorioId: string,
    session?: ClientSession
  ): Promise<number> {
    return this.authUserModel
      .countDocuments({ consultorioId })
      .session(session || null)
      .exec();
  }

  async createUser(
    user: Partial<AuthUser>,
    session?: ClientSession
  ): Promise<AuthUserDocument> {
    const created = new this.authUserModel({
      ...user,
      email: user.email?.trim().toLowerCase(),
    });
    return created.save({ session });
  }

  async updateUserByEmail(
    email: string,
    update: Partial<AuthUser>,
    session?: ClientSession
  ): Promise<AuthUserDocument | null> {
    return this.authUserModel
      .findOneAndUpdate(
        { email: email.trim().toLowerCase() },
        { $set: update },
        { new: true, session }
      )
      .exec();
  }

  async markCalendarUnlinked(email: string): Promise<boolean> {
    const result = await this.authUserModel
      .updateOne(
        { email: email.trim().toLowerCase() },
        { $set: { isCalendarLinked: false }, $unset: { encryptedRefreshToken: 1 } }
      )
      .exec();
    return result.matchedCount > 0;
  }

  async upsertUserByEmail(
    email: string,
    user: Partial<AuthUser>,
    session?: ClientSession
  ): Promise<AuthUserDocument> {
    const doc = await this.authUserModel
      .findOneAndUpdate(
        { email: email.trim().toLowerCase() },
        { $set: user },
        { upsert: true, new: true, session, runValidators: true }
      )
      .exec();
    return doc!;
  }

  async preCreateAffiliates(
    affiliates: Array<{
      email: string;
      consultorioId: string;
      nombre_consultorio: string;
    }>,
    session?: ClientSession
  ): Promise<void> {
    for (const aff of affiliates) {
      await this.authUserModel.updateOne(
        { email: aff.email.trim().toLowerCase() },
        {
          $setOnInsert: {
            email: aff.email.trim().toLowerCase(),
            nombre_completo: '',
            nombres: '',
            apellidos: '',
            consultorioId: aff.consultorioId,
            nombre_consultorio: aff.nombre_consultorio,
            rol: 'Medico_Afiliado',
            customPermissions: [],
            isCalendarLinked: false,
            status: 'INVITED',
          },
        },
        { upsert: true, session }
      );
    }
  }

  async ensureProcedureCounter(): Promise<void> {
    const ids = await this.procedureModel.distinct('idProcedimiento');
    const max = ids
      .map((id) => Number(/^PROC-EST-(\d+)$/.exec(id)?.[1] ?? 0))
      .reduce((a, b) => Math.max(a, b), 0);
    if (max > 0) {
      await this.counterModel.updateOne(
        { _id: 'procedureId' },
        { $max: { sequence_value: max } },
        { upsert: true }
      );
    }
  }

  async findAll(
    includeInactive = false,
    consultorioId?: string
  ): Promise<IProcedure[]> {
    const filter: Record<string, unknown> = includeInactive
      ? {}
      : { isActive: { $ne: false } };

    if (consultorioId) {
      if (consultorioId === 'consultorio-default') {
        filter['$or'] = [
          { consultorioId: 'consultorio-default' },
          { consultorioId: { $exists: false } },
        ];
      } else {
        filter['consultorioId'] = consultorioId;
      }
    }

    return this.procedureModel
      .find(filter)
      .select('-_id -__v -createdAt -updatedAt')
      .lean<IProcedure[]>()
      .exec();
  }

  async findById(idProcedimiento: string): Promise<IProcedure | null> {
    return this.procedureModel
      .findOne({ idProcedimiento })
      .select('-_id -__v -createdAt -updatedAt')
      .lean<IProcedure>()
      .exec();
  }

  async findByDoctor(doctorCedula: string): Promise<IProcedure[]> {
    return this.procedureModel
      .find({ medicosRelacionados: doctorCedula, isActive: { $ne: false } })
      .select('-_id -__v -createdAt -updatedAt')
      .lean<IProcedure[]>()
      .exec();
  }

  async findByNameNormalized(
    nombre: string,
    excludeId?: string
  ): Promise<ProcedureDocument | null> {
    const filter: Record<string, unknown> = {
      nombreProcedimiento: nombre.trim(),
    };
    if (excludeId) {
      filter['idProcedimiento'] = { $ne: excludeId };
    }
    return this.procedureModel
      .findOne(filter)
      .collation({ locale: 'es', strength: 1 })
      .exec();
  }

  async createProcedure(
    data: Partial<Procedure>,
    session?: ClientSession
  ): Promise<ProcedureDocument> {
    const [created] = await this.procedureModel.create([data], { session });
    return created;
  }

  async updateProcedure(
    idProcedimiento: string,
    data: Partial<Procedure>,
    session?: ClientSession
  ): Promise<IProcedure | null> {
    return this.procedureModel
      .findOneAndUpdate(
        { idProcedimiento },
        { $set: data },
        { new: true, session, runValidators: true }
      )
      .select('-_id -__v -createdAt -updatedAt')
      .lean<IProcedure>()
      .exec();
  }

  async softDeleteIfFree(idProcedimiento: string): Promise<number> {
    const result = await this.procedureModel
      .updateOne(
        {
          idProcedimiento,
          isActive: { $ne: false },
          medicosRelacionados: { $size: 0 },
        },
        { $set: { isActive: false } }
      )
      .exec();
    return result.matchedCount;
  }

  async findDoctorsByCedulas(cedulas: string[]): Promise<IActiveProfessional[]> {
    return this.professionalModel
      .find({ cedula: { $in: cedulas }, isActive: { $ne: false } })
      .select('-_id -__v -createdAt -updatedAt')
      .lean<IActiveProfessional[]>()
      .exec();
  }

  async findAllDoctors(
    filter?: IGetDoctorsQueryRequest | boolean
  ): Promise<IActiveProfessional[]> {
    const options: IGetDoctorsQueryRequest =
      typeof filter === 'boolean' ? { includeInactive: filter } : filter ?? {};

    const query: Record<string, unknown> = {};

    if (!options.includeInactive) {
      query['isActive'] = { $ne: false };
    }

    if (options.categorySlug) {
      query['specialtyCategory.slug'] = options.categorySlug;
    }

    if (options.consultorioId) {
      if (options.consultorioId === 'consultorio-default') {
        query['$or'] = [
          { consultorioId: 'consultorio-default' },
          { consultorioId: { $exists: false } },
        ];
      } else {
        query['consultorioId'] = options.consultorioId;
      }
    }

    return this.professionalModel
      .find(query)
      .select('-_id -__v -createdAt -updatedAt')
      .lean<IActiveProfessional[]>()
      .exec();
  }

  async createProfessional(
    data: Partial<ActiveProfessional>,
    session?: ClientSession
  ): Promise<ActiveProfessionalDocument> {
    const [created] = await this.professionalModel.create([data], { session });
    return created;
  }

  async findProfessionalByCedula(
    cedula: string,
    session?: ClientSession
  ): Promise<ActiveProfessionalDocument | null> {
    return this.professionalModel
      .findOne({ cedula })
      .session(session || null)
      .exec();
  }

  async updateProfessional(
    cedula: string,
    data: Partial<ActiveProfessional>,
    session?: ClientSession
  ): Promise<ActiveProfessionalDocument | null> {
    return this.professionalModel
      .findOneAndUpdate(
        { cedula },
        { $set: data },
        { new: true, session, runValidators: true }
      )
      .exec();
  }

  async pullDoctorFromProcedures(
    procedureIds: string[],
    doctorCedula: string,
    session?: ClientSession
  ): Promise<void> {
    if (!procedureIds || procedureIds.length === 0) return;
    await this.procedureModel
      .updateMany(
        { idProcedimiento: { $in: procedureIds } },
        { $pull: { medicosRelacionados: doctorCedula } },
        { session }
      )
      .exec();
  }

  async addDoctorToProcedures(
    procedureIds: string[],
    doctorCedula: string,
    session?: ClientSession
  ): Promise<void> {
    if (!procedureIds || procedureIds.length === 0) return;
    await this.procedureModel
      .updateMany(
        { idProcedimiento: { $in: procedureIds }, isActive: { $ne: false } },
        { $addToSet: { medicosRelacionados: doctorCedula } },
        { session }
      )
      .exec();
  }

  async count(): Promise<number> {
    return this.procedureModel.countDocuments().exec();
  }

  async insertMany(procedures: IProcedure[]): Promise<void> {
    await this.procedureModel.insertMany(procedures);
  }

  async findAllAreaCodes(): Promise<IAreaCode[]> {
    return this.areaCodeModel
      .find(
        {},
        {
          _id: 0,
          code: 1,
          country: 1,
          flag: 1,
          pattern: 1,
          errorMessage: 1,
        }
      )
      .sort({ country: 1 })
      .lean<IAreaCode[]>()
      .exec();
  }

  async findAllCategories(onlyActive = true): Promise<IMedicalCategory[]> {
    const filter = onlyActive ? { isActive: true } : {};
    return this.categoryModel
      .find(filter)
      .select('-_id -__v -createdAt -updatedAt')
      .sort({ name: 1 })
      .lean<IMedicalCategory[]>()
      .exec();
  }

  async countCategories(): Promise<number> {
    return this.categoryModel.countDocuments().exec();
  }

  async insertManyCategories(categories: IMedicalCategory[]): Promise<void> {
    await this.categoryModel.insertMany(categories);
  }
}
