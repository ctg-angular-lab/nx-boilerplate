import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  Query,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import {
  IAvailableDate,
  IDayAvailability,
} from '@nx-boilerplate/api-interfaces';
import {
  CreateAppointmentBodyDto,
  CreateWaitlistBodyDto,
  GetAvailableDatesQueryDto,
} from '@nx-boilerplate/shared-dtos';
import { firstValueFrom, timeout } from 'rxjs';
import { getWeekWindow } from '@nx-boilerplate/utils';
import { NoCacheInterceptor } from '../interceptors/no-cache.interceptor';
import { JwtAuthGuard } from '../guards/jwt-auth.guard';

@Controller('appointments')
@UseGuards(JwtAuthGuard)
@UseInterceptors(NoCacheInterceptor)
export class AppointmentsController {
  constructor(
    @Inject('SCHEDULING_SERVICE')
    private readonly schedulingClient: ClientProxy,
  ) {}

  @Get('available-dates')
  async getAvailableDates(
    @Query() query: GetAvailableDatesQueryDto,
  ): Promise<IAvailableDate[] | IDayAvailability[]> {
    let startDate = query.startDate;
    let endDate = query.endDate;

    if (!startDate || !endDate) {
      const window = getWeekWindow(0);
      startDate = startDate || window.startDate;
      endDate = endDate || window.endDate;
    }

    const payload = {
      ...query,
      startDate,
      endDate,
    };

    return firstValueFrom(
      this.schedulingClient
        .send<IAvailableDate[] | IDayAvailability[]>(
          'appointments.get-available-dates',
          payload,
        )
        .pipe(timeout(10000)),
    );
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async createAppointment(@Body() body: CreateAppointmentBodyDto) {
    const result = await firstValueFrom(
      this.schedulingClient
        .send('appointments.create', body)
        .pipe(timeout(10000)),
    );

    return {
      ...result,
      status: 'TENTATIVE',
      colorId: '5',
    };
  }

  @Post('waitlist')
  @HttpCode(HttpStatus.CREATED)
  async createWaitlist(@Body() body: CreateWaitlistBodyDto) {
    return firstValueFrom(
      this.schedulingClient
        .send('waitlist.create', body)
        .pipe(timeout(5000)),
    );
  }
}
