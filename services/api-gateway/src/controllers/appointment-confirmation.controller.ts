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
  Query,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { IAppointmentDashboard } from '@nx-boilerplate/api-interfaces';
import {
  GetDailyAppointmentsQueryDto,
  UpdateAppointmentStatusDto,
} from '@nx-boilerplate/shared-dtos';
import { firstValueFrom, timeout } from 'rxjs';
import { NoCacheInterceptor } from '../interceptors/no-cache.interceptor';
import { JwtAuthGuard } from '../guards/jwt-auth.guard';

@Controller('appointments')
@UseGuards(JwtAuthGuard)
@UseInterceptors(NoCacheInterceptor)
export class AppointmentConfirmationController {
  constructor(
    @Inject('SCHEDULING_SERVICE')
    private readonly schedulingClient: ClientProxy,
    @Inject('PATIENTS_SERVICE')
    private readonly patientsClient: ClientProxy,
  ) {}

  @Get('daily')
  async getDailyAppointments(
    @Query() query: GetDailyAppointmentsQueryDto,
  ): Promise<IAppointmentDashboard[]> {
    return firstValueFrom(
      this.schedulingClient
        .send<IAppointmentDashboard[]>('appointments.get-daily', query)
        .pipe(timeout(5000)),
    );
  }

  @Patch(':id/status')
  async updateAppointmentStatus(
    @Param('id') id: string,
    @Body() body: UpdateAppointmentStatusDto,
  ): Promise<IAppointmentDashboard> {
    const updated = await firstValueFrom(
      this.schedulingClient
        .send<IAppointmentDashboard>('appointments.update-status', {
          appointmentId: id,
          status: body.status,
        })
        .pipe(timeout(10000)),
    );

    // Si la cita fue confirmada exitosamente, emitimos asíncronamente el evento hacia patients_queue
    if (body.status === 'CONFIRMED' && updated) {
      this.patientsClient.emit('appointment.confirmed', {
        appointmentId: updated.appointmentId,
        patientNationalId: updated.patientNationalId,
        doctorCedula: updated.doctorCedula,
        doctorEmail: updated.doctorEmail,
        procedureId: updated.procedureId,
        procedureName: updated.procedureName,
        appointmentDate: new Date(updated.startTime).toISOString(),
      });
    }

    return updated;
  }

  @Post(':id/track-contact')
  @HttpCode(HttpStatus.ACCEPTED)
  async trackContact(@Param('id') id: string) {
    this.schedulingClient.emit('appointments.contact-tracked', {
      appointmentId: id,
    });

    return {
      message: 'Registro de contacto encolado exitosamente',
    };
  }
}
