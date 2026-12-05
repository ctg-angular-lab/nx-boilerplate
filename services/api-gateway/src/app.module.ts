import { Module } from '@nestjs/common';
import { ClientsModule, Transport } from '@nestjs/microservices';
import { HealthController } from './controllers/health.controller';
import { PatientsController } from './controllers/patients.controller';
import { AppointmentsController } from './controllers/appointments.controller';
import { AppointmentConfirmationController } from './controllers/appointment-confirmation.controller';
import { ProceduresController } from './controllers/procedures.controller';
import { DoctorsController } from './controllers/doctors.controller';
import { AreaCodesController } from './controllers/area-codes.controller';
import { CategoriesController } from './controllers/categories.controller';
import { ClinicalRecordsController } from './controllers/clinical-records.controller';
import { AuthController } from './controllers/auth.controller';
import { JwtService } from './services/jwt.service';
import { AuthGatewayService } from './services/auth-gateway.service';
import { TokenBlacklistService } from './services/token-blacklist.service';
import { JwtAuthGuard } from './guards/jwt-auth.guard';

@Module({
  imports: [
    ClientsModule.register([
      {
        name: 'PATIENTS_SERVICE',
        transport: Transport.RMQ,
        options: {
          urls: [process.env.RABBITMQ_URI || 'amqp://localhost:5672'],
          queue:
            process.env.RABBITMQ_PATIENTS_QUEUE ||
            process.env.PATIENTS_QUEUE ||
            'patients_queue',
          queueOptions: {
            durable: true,
          },
        },
      },
      {
        name: 'SCHEDULING_SERVICE',
        transport: Transport.RMQ,
        options: {
          urls: [process.env.RABBITMQ_URI || 'amqp://localhost:5672'],
          queue:
            process.env.RABBITMQ_SCHEDULING_QUEUE ||
            process.env.SCHEDULING_QUEUE ||
            'scheduling_queue',
          queueOptions: {
            durable: true,
          },
        },
      },
      {
        name: 'PROCEDURES_SERVICE',
        transport: Transport.RMQ,
        options: {
          urls: [process.env.RABBITMQ_URI || 'amqp://localhost:5672'],
          queue:
            process.env.RABBITMQ_PROCEDURES_QUEUE || 'procedures_queue',
          queueOptions: {
            durable: true,
          },
        },
      },
    ]),
  ],
  controllers: [
    HealthController,
    PatientsController,
    AppointmentsController,
    AppointmentConfirmationController,
    ProceduresController,
    DoctorsController,
    AreaCodesController,
    CategoriesController,
    ClinicalRecordsController,
    AuthController,
  ],
  providers: [
    JwtService,
    TokenBlacklistService,
    AuthGatewayService,
    JwtAuthGuard,
  ],
})
export class AppModule {}
