import {
  IsArray,
  IsEmail,
  IsEnum,
  IsISO8601,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  Length,
  Matches,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import {
  ICompleteRegistrationRequest,
  IGoogleTokenRevokedEvent,
  IReauthorizeCalendarRequest,
  ISpecialtyCategoryRef,
  IUserLoggedOutEvent,
  IWorkSchedule,
  UserRole,
} from '@nx-boilerplate/api-interfaces';
import { SpecialtyCategoryRefDto, WorkScheduleDto } from './professional.dto';

export class UserLoggedOutEventDto implements IUserLoggedOutEvent {
  @IsEmail({}, { message: 'El correo electrónico no es válido' })
  @IsNotEmpty({ message: 'El correo electrónico es obligatorio' })
  email!: string;

  @IsString({ message: 'El consultorioId debe ser una cadena de texto' })
  @IsNotEmpty({ message: 'El consultorioId es obligatorio' })
  consultorioId!: string;

  @IsISO8601({}, { message: 'loggedOutAt debe ser una fecha ISO8601 válida' })
  @IsNotEmpty({ message: 'La fecha de cierre de sesión es obligatoria' })
  loggedOutAt!: string;
}

export class GoogleExchangeCodeDto {
  @IsString({ message: 'El código de autorización debe ser una cadena de texto' })
  @IsNotEmpty({ message: 'El código de autorización de Google es obligatorio' })
  code!: string;

  @IsOptional()
  @IsString({ message: 'El redirectUri debe ser una cadena de texto' })
  redirectUri?: string;
}

export class GoogleTokenRevokedEventDto implements IGoogleTokenRevokedEvent {
  @IsEmail({}, { message: 'El email del evento de revocación no es válido' })
  @IsNotEmpty({ message: 'El email es obligatorio' })
  email!: string;

  @IsOptional()
  @IsString({ message: 'El motivo debe ser una cadena de texto' })
  reason?: string;
}

export class ReauthorizeCalendarDto implements IReauthorizeCalendarRequest {
  @IsString({ message: 'El código de autorización debe ser una cadena de texto' })
  @IsNotEmpty({ message: 'El código de autorización de Google es obligatorio' })
  code!: string;

  @IsOptional()
  @IsString({ message: 'El redirectUri debe ser una cadena de texto' })
  redirectUri?: string;
}

export class CompleteRegistrationDto implements ICompleteRegistrationRequest {
  @IsString({ message: 'El token de onboarding debe ser una cadena de texto' })
  @IsNotEmpty({ message: 'El token de onboarding temporal es obligatorio' })
  onboardingToken!: string;

  @IsString({ message: 'La cédula debe ser una cadena de texto' })
  @Matches(/^\d{7,15}$/, {
    message: 'La cédula debe ser numérica entre 7 y 15 dígitos',
  })
  cedula!: string;

  @IsString({ message: 'Los nombres deben ser una cadena de texto' })
  @Length(2, 60, { message: 'Los nombres deben tener entre 2 y 60 caracteres' })
  nombres!: string;

  @IsString({ message: 'Los apellidos deben ser una cadena de texto' })
  @Length(2, 60, { message: 'Los apellidos deben tener entre 2 y 60 caracteres' })
  apellidos!: string;

  @IsString({ message: 'El celular debe ser una cadena de texto' })
  @IsNotEmpty({ message: 'El celular de contacto es obligatorio' })
  celular!: string;

  @IsString({ message: 'La profesión debe ser una cadena de texto' })
  @Length(2, 80, { message: 'La profesión debe tener entre 2 y 80 caracteres' })
  profesion!: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => SpecialtyCategoryRefDto)
  specialtyCategory?: ISpecialtyCategoryRef;

  @IsOptional()
  @IsString({ message: 'El acto administrativo debe ser una cadena de texto' })
  @Length(0, 100, {
    message: 'El acto administrativo no debe superar los 100 caracteres',
  })
  actoAdministrativo?: string;

  @IsObject({ message: 'El horario de trabajo debe ser un objeto' })
  @ValidateNested()
  @Type(() => WorkScheduleDto)
  horarioTrabajo!: IWorkSchedule;

  @IsOptional()
  @IsString({ message: 'El nombre del consultorio debe ser una cadena de texto' })
  @Length(2, 80, {
    message: 'El nombre del consultorio debe tener entre 2 y 80 caracteres',
  })
  nombre_consultorio?: string;

  @IsOptional()
  @IsArray({ message: 'correo_afiliados debe ser una lista de correos' })
  @IsEmail({}, { each: true, message: 'Cada afiliado debe ser un correo electrónico válido' })
  correo_afiliados?: string[];

  @IsOptional()
  @IsEnum(['Super_Admin', 'Medico_Afiliado', 'Recepcionista'], {
    message: 'El rol debe ser Super_Admin, Medico_Afiliado o Recepcionista',
  })
  rol?: UserRole;
}
