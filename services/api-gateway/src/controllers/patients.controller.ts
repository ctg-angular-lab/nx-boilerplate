import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Patch,
  Post,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import {
  CreatePatientDto,
  FindPatientByNationalIdDto,
  UpdatePatientDto,
} from '@nx-boilerplate/shared-dtos';
import { ICitaMedica, IPatientHistory } from '@nx-boilerplate/api-interfaces';
import { firstValueFrom, timeout } from 'rxjs';
import { CurrentConsultorio } from '../decorators/current-consultorio.decorator';
import { NoCacheInterceptor } from '../interceptors/no-cache.interceptor';
import { JwtAuthGuard } from '../guards/jwt-auth.guard';

@Controller('patients')
@UseGuards(JwtAuthGuard)
@UseInterceptors(NoCacheInterceptor)
export class PatientsController {
  constructor(
    @Inject('PATIENTS_SERVICE') private readonly patientsClient: ClientProxy,
  ) {}

  @Get()
  async getAllPatients(
    @CurrentConsultorio() consultorioId: string
  ): Promise<IPatientHistory[]> {
    return firstValueFrom(
      this.patientsClient
        .send<IPatientHistory[]>('patients.find-all', { consultorioId })
        .pipe(timeout(5000))
    );
  }

  @Get(':nationalId')
  async getPatientByNationalId(
    @Param() params: FindPatientByNationalIdDto,
  ): Promise<IPatientHistory> {
    return firstValueFrom(
      this.patientsClient
        .send<IPatientHistory>('patients.find-by-national-id', {
          nationalId: params.nationalId,
        })
        .pipe(timeout(5000))
    );
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async createPatient(
    @Body() createPatientDto: CreatePatientDto,
    @CurrentConsultorio() consultorioId: string,
  ): Promise<IPatientHistory> {
    return firstValueFrom(
      this.patientsClient
        .send<IPatientHistory>('patients.create', {
          ...createPatientDto,
          consultorioId,
        })
        .pipe(timeout(5000))
    );
  }

  @Patch(':nationalId')
  async updatePatient(
    @Param() params: FindPatientByNationalIdDto,
    @Body() updatePatientDto: UpdatePatientDto,
  ): Promise<IPatientHistory> {
    return firstValueFrom(
      this.patientsClient
        .send<IPatientHistory>('patients.update', {
          nationalId: params.nationalId,
          data: updatePatientDto,
        })
        .pipe(timeout(5000))
    );
  }

  @Get(':nationalId/clinical-records')
  async getPatientClinicalRecords(
    @Param() params: FindPatientByNationalIdDto,
  ): Promise<ICitaMedica[]> {
    return firstValueFrom(
      this.patientsClient
        .send<ICitaMedica[]>('clinical-records.find-by-patient', {
          nationalId: params.nationalId,
        })
        .pipe(timeout(5000))
    );
  }
}
