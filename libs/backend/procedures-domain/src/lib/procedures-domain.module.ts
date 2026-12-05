import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Procedure, ProcedureSchema } from './schemas/procedure.schema';
import {
  ActiveProfessional,
  ActiveProfessionalSchema,
} from './schemas/active-professional.schema';
import { AreaCode, AreaCodeSchema } from './schemas/area-code.schema';
import { Counter, CounterSchema } from './schemas/counter.schema';
import { Category, CategorySchema } from './schemas/category.schema';
import { AuthUser, AuthUserSchema } from './schemas/auth-user.schema';
import { ProceduresRepository } from './repositories/procedures.repository';
import { ProceduresSeeder } from './seeders/procedures.seeder';
import { ProceduresDomainService } from './services/procedures-domain.service';
import { TokenEncryptionUtil } from './utils/token-encryption.util';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Procedure.name, schema: ProcedureSchema },
      { name: ActiveProfessional.name, schema: ActiveProfessionalSchema },
      { name: AreaCode.name, schema: AreaCodeSchema },
      { name: Counter.name, schema: CounterSchema },
      { name: Category.name, schema: CategorySchema },
      { name: AuthUser.name, schema: AuthUserSchema },
    ]),
  ],
  providers: [
    ProceduresRepository,
    ProceduresSeeder,
    ProceduresDomainService,
    TokenEncryptionUtil,
  ],
  exports: [ProceduresDomainService, ProceduresRepository, TokenEncryptionUtil],
})
export class ProceduresDomainModule {}

