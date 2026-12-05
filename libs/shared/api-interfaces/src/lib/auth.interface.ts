import { ISpecialtyCategoryRef } from './medical-category.interface';
import { IWorkSchedule } from './procedure.interface';

export type UserRole = 'Super_Admin' | 'Medico_Afiliado' | 'Recepcionista';
export type UserAccountStatus = 'INVITED' | 'ACTIVE' | 'INACTIVE';

export interface IAuthUser {
  email: string;
  cedula?: string;
  nombre_completo: string;
  nombres: string;
  apellidos: string;
  celular?: string;
  avatarUrl?: string;
  consultorioId: string;
  nombre_consultorio: string;
  rol: UserRole;
  customPermissions: string[];
  isCalendarLinked: boolean;
  status: UserAccountStatus;
  createdAt?: string;
  updatedAt?: string;
}

export interface IAuthWorkspace {
  consultorioId: string;
  nombre_consultorio: string;
  hasAffiliates?: boolean;
}

export interface IAuthSessionResponse {
  accessToken: string;
  user: IAuthUser;
  workspace: IAuthWorkspace;
}

export interface IGooglePreFillProfile {
  email: string;
  nombres: string;
  apellidos: string;
  celular?: string;
  avatarUrl?: string;
}

export interface IGoogleInvitationContext {
  isInvited: boolean;
  consultorioId?: string;
  nombre_consultorio?: string;
  invitedByEmail?: string;
}

/** Scope mínimo y suficiente para leer/crear/modificar eventos de calendario */
export const GOOGLE_CALENDAR_EVENTS_SCOPE =
  'https://www.googleapis.com/auth/calendar.events';

export interface IGoogleTokenRevokedEvent {
  email: string;
  reason?: string;
}

export interface IUserLoggedOutEvent {
  email: string;
  consultorioId: string;
  loggedOutAt: string;
}

export interface IReauthorizeCalendarRequest {
  code: string;
  redirectUri?: string;
}

export interface IReauthorizeCalendarResponse {
  isCalendarLinked: boolean;
  user: IAuthUser;
}

export interface IGooglePreFillResponse {
  /** true cuando el usuario es nuevo y Google no entregó refresh_token: el front debe pedir consentimiento de Calendar */
  needsCalendarConsent?: boolean;
  isRegistered: boolean;
  /** Presente cuando isRegistered === true (usuario existente con sesión directa) */
  session?: IAuthSessionResponse;
  /** Presente cuando isRegistered === false (token temporal JWT firmado de 15 min para registro) */
  onboardingToken?: string;
  prefill?: IGooglePreFillProfile;
  invitation?: IGoogleInvitationContext;
}

export interface ICompleteRegistrationRequest {
  onboardingToken: string;
  cedula: string;
  nombres: string;
  apellidos: string;
  celular: string;
  profesion: string;
  specialtyCategory?: ISpecialtyCategoryRef;
  actoAdministrativo?: string;
  horarioTrabajo: IWorkSchedule;
  nombre_consultorio?: string;
  correo_afiliados?: string[];
  rol?: UserRole;
}
