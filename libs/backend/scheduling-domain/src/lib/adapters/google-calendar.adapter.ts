import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { ClientProxy, RpcException } from '@nestjs/microservices';
import { google, calendar_v3 } from 'googleapis';
import * as fs from 'fs';
import {
  ICalendarProvider,
  ICalendarBusyResult,
  ICalendarEventItem,
  ITimeSlot,
  ICreateAppointmentEvent,
} from '../ports/calendar-provider.port';
import {
  DoctorCalendarTokenDocument,
  DoctorCalendarTokenReadModel,
} from '../schemas/doctor-calendar-token.read-model';
import { GOOGLE_CALENDAR_EVENTS_SCOPE } from '@nx-boilerplate/api-interfaces';
import { CalendarTokenDecryptUtil } from '../utils/calendar-token-decrypt.util';

/** Token de inyección del cliente RMQ hacia procedures_queue (solo para emitir eventos) */
export const PROCEDURES_EVENTS_CLIENT = 'PROCEDURES_EVENTS_CLIENT';

/** Ventana de deduplicación de eventos de revocación por médico (ms) */
const REVOCATION_DEDUPE_WINDOW_MS = 5 * 60 * 1000;

interface IResolvedCalendarClient {
  client: calendar_v3.Calendar;
  /** true cuando se opera con el refresh token OAuth delegado del médico */
  delegated: boolean;
}

@Injectable()
export class GoogleCalendarAdapter implements ICalendarProvider {
  private readonly logger = new Logger(GoogleCalendarAdapter.name);
  private calendarClient!: calendar_v3.Calendar;
  private readonly revocationEmittedAt = new Map<string, number>();

  constructor(
    @Optional()
    @InjectModel(DoctorCalendarTokenReadModel.name)
    private readonly doctorTokenModel?: Model<DoctorCalendarTokenDocument>,
    @Optional()
    private readonly decryptUtil?: CalendarTokenDecryptUtil,
    @Optional()
    @Inject(PROCEDURES_EVENTS_CLIENT)
    private readonly proceduresClient?: ClientProxy
  ) {
    this.initGoogleClient();
  }

  private initGoogleClient(): void {
    try {
      let clientEmail = process.env['GOOGLE_SERVICE_ACCOUNT_EMAIL'];
      let privateKey = process.env['GOOGLE_PRIVATE_KEY'];

      const credentialsPath = process.env['GOOGLE_APPLICATION_CREDENTIALS'];

      if (credentialsPath && fs.existsSync(credentialsPath)) {
        this.logger.log(`Cargando credenciales de Service Account desde archivo: ${credentialsPath}`);
        const fileContent = fs.readFileSync(credentialsPath, 'utf8');
        const parsed = JSON.parse(fileContent);
        clientEmail = parsed.client_email;
        privateKey = parsed.private_key;
      }

      if (!clientEmail || !privateKey) {
        this.logger.warn(
          'Faltan variables de Service Account de Google Calendar. Se operará exclusivamente con tokens OAuth delegados.'
        );
        return;
      }

      const normalizedPrivateKey = privateKey.replace(/\\n/g, '\n');

      const auth = new google.auth.JWT({
        email: clientEmail,
        key: normalizedPrivateKey,
        scopes: [GOOGLE_CALENDAR_EVENTS_SCOPE],
      });

      this.calendarClient = google.calendar({ version: 'v3', auth });
      this.logger.log('Cliente Google Calendar v3 inicializado exitosamente');
    } catch (error) {
      this.logger.error(`Error al inicializar cliente de Google Calendar: ${(error as Error).message}`);
    }
  }

  /**
   * Resuelve el cliente de Google Calendar para el médico especificado:
   * 1. Si el médico tiene token OAuth delegado en auth-users, lo descifra y opera con sus permisos.
   * 2. Si no, recurre al cliente de Service Account corporativo por defecto.
   */
  private async getCalendarClient(doctorEmail: string): Promise<IResolvedCalendarClient> {
    if (this.doctorTokenModel && this.decryptUtil) {
      try {
        const doctorDoc = await this.doctorTokenModel
          .findOne({ email: doctorEmail.toLowerCase().trim() })
          .exec();

        if (
          doctorDoc &&
          doctorDoc.isCalendarLinked &&
          doctorDoc.encryptedRefreshToken
        ) {
          const decryptedToken = this.decryptUtil.decrypt(
            doctorDoc.encryptedRefreshToken
          );

          if (decryptedToken) {
            const oauth2Client = new google.auth.OAuth2(
              process.env['GOOGLE_CLIENT_ID'] || '',
              process.env['GOOGLE_CLIENT_SECRET'] || ''
            );
            oauth2Client.setCredentials({ refresh_token: decryptedToken });
            return { client: google.calendar({ version: 'v3', auth: oauth2Client }), delegated: true };
          }
        }
      } catch (err) {
        this.logger.warn(
          `No se pudo resolver el token delegado para ${doctorEmail}, usando fallback corporativo: ${
            (err as Error).message
          }`
        );
      }
    }

    if (!this.calendarClient) {
      throw new RpcException(
        `No hay credenciales válidas (OAuth delegado ni Service Account) para acceder al calendario de ${doctorEmail}`
      );
    }

    return { client: this.calendarClient, delegated: false };
  }

  /** Detecta que Google rechazó el refresh token (revocado, expirado o sin scopes de Calendar) */
  private isRevokedTokenError(error: unknown): boolean {
    const err = error as {
      message?: string;
      response?: {
        data?: {
          error?:
            | string
            | {
                status?: string;
                message?: string;
                errors?: Array<{ reason?: string }>;
              };
        };
      };
    };
    const msg = typeof err?.message === 'string' ? err.message.toLowerCase() : '';
    const dataErr = err?.response?.data?.error;
    const hasInsufficientReason =
      typeof dataErr === 'object' &&
      dataErr !== null &&
      (dataErr.status === 'PERMISSION_DENIED' ||
        dataErr.errors?.some((e) => e.reason === 'insufficientPermissions') === true);

    return (
      dataErr === 'invalid_grant' ||
      msg.includes('invalid_grant') ||
      msg.includes('insufficient authentication scopes') ||
      msg.includes('access_token_scope_insufficient') ||
      hasInsufficientReason
    );
  }

  /**
   * Notifica por RabbitMQ (fire-and-forget) que el token del médico fue revocado.
   * scheduling-service NO escribe en auth-users: procedures-service es el único dueño.
   */
  private notifyTokenRevoked(doctorEmail: string): void {
    const email = doctorEmail.toLowerCase().trim();
    const now = Date.now();
    const last = this.revocationEmittedAt.get(email);
    if (last && now - last < REVOCATION_DEDUPE_WINDOW_MS) {
      return;
    }
    this.revocationEmittedAt.set(email, now);

    try {
      this.proceduresClient
        ?.emit('google.token.revoked', { email, reason: 'invalid_grant' })
        .subscribe({
          error: (e: Error) =>
            this.logger.error(`No se pudo emitir google.token.revoked: ${e.message}`),
        });
      this.logger.warn(`Token de Google revocado para ${email}; evento emitido.`);
    } catch (e) {
      this.logger.error(`No se pudo emitir google.token.revoked: ${(e as Error).message}`);
    }
  }

  async getEventsInRange(doctorEmail: string, fromDate: Date, toDate: Date): Promise<ICalendarEventItem[]> {
    let delegated = false;
    try {
      const resolved = await this.getCalendarClient(doctorEmail);
      delegated = resolved.delegated;
      const response = await resolved.client.events.list({
        calendarId: doctorEmail,
        timeMin: fromDate.toISOString(),
        timeMax: toDate.toISOString(),
        singleEvents: true,
        orderBy: 'startTime',
      });

      const rawItems = response.data.items || [];
      const validEvents: ICalendarEventItem[] = [];

      for (const event of rawItems) {
        const startIso = event.start?.dateTime || event.start?.date;
        const endIso = event.end?.dateTime || event.end?.date;
        if (!startIso || !endIso) {
          continue;
        }

        const attendees = event.attendees || [];
        const doctorAttendee = attendees.find((a) => a.email?.toLowerCase() === doctorEmail.toLowerCase());
        const patientAttendee = attendees.find((a) => a.email?.toLowerCase() !== doctorEmail.toLowerCase());

        const doctorResponse = doctorAttendee?.responseStatus;
        const patientResponse = patientAttendee?.responseStatus;

        // Regla de Veto
        let derivedStatus: 'CANCELLED' | 'CONFIRMED' | 'TENTATIVE';
        if (doctorResponse === 'declined' || patientResponse === 'declined' || event.status === 'cancelled') {
          derivedStatus = 'CANCELLED';
        } else if (patientResponse === 'accepted' || event.status === 'confirmed') {
          derivedStatus = 'CONFIRMED';
        } else {
          derivedStatus = 'TENTATIVE';
        }

        // Excluir eventos cancelados o vetados
        if (derivedStatus === 'CANCELLED') {
          continue;
        }

        const isCreatedByApp = Boolean(
          event.summary?.startsWith('Cita Médica:') || event.description?.includes('Procedimiento:')
        );

        validEvents.push({
          id: event.id || '',
          summary: event.summary || '',
          start: new Date(startIso),
          end: new Date(endIso),
          colorId: event.colorId || null,
          isCreatedByApp,
          derivedStatus,
        });
      }

      return validEvents;
    } catch (error) {
      if (delegated && this.isRevokedTokenError(error)) {
        this.notifyTokenRevoked(doctorEmail);
      }
      this.logger.warn(
        `Error al obtener eventos de Google Calendar para ${doctorEmail}: ${(error as Error).message}`
      );
      throw error;
    }
  }

  async getBusyIntervals(calendarEmail: string, fromDate: Date, toDate: Date): Promise<ICalendarBusyResult> {
    try {
      const events = await this.getEventsInRange(calendarEmail, fromDate, toDate);
      const intervals: ITimeSlot[] = events.map((event) => ({
        start: event.start,
        end: event.end,
      }));

      return { intervals, isSynced: true };
    } catch (error) {
      this.logger.warn(
        `No se pudo sincronizar Google Calendar para ${calendarEmail} (${(error as Error).message}). ` +
          `Marcando como no sincronizado.`
      );
      return { intervals: [], isSynced: false };
    }
  }

  async createEvent(eventData: ICreateAppointmentEvent): Promise<string | null> {
    let delegated = false;
    try {
      const descriptionLines = [
        `Procedimiento: ${eventData.procedureName}`,
        `Paciente: ${eventData.patientFullName}`,
        `Correo: ${eventData.patientEmail}`,
        ...(eventData.patientPhone ? [`Teléfono: ${eventData.patientPhone}`] : []),
        ...(eventData.patientNationalId ? [`Cédula: ${eventData.patientNationalId}`] : []),
        `Notas: ${eventData.notes || 'Ninguna'}`,
      ];

      const resolved = await this.getCalendarClient(eventData.doctorEmail);
      delegated = resolved.delegated;
      const response = await resolved.client.events.insert({
        calendarId: eventData.doctorEmail,
        sendUpdates: 'none',
        requestBody: {
          summary: `Cita Médica: ${eventData.procedureName} - ${eventData.patientFullName}`,
          description: descriptionLines.join('\n'),
          status: 'tentative',
          colorId: '5',
          start: {
            dateTime: eventData.startTime.toISOString(),
            timeZone: 'America/Bogota',
          },
          end: {
            dateTime: eventData.endTime.toISOString(),
            timeZone: 'America/Bogota',
          },
          extendedProperties: {
            private: {
              procedureName: eventData.procedureName,
              patientFullName: eventData.patientFullName,
              patientEmail: eventData.patientEmail,
              patientPhone: eventData.patientPhone || '',
              patientNationalId: eventData.patientNationalId || '',
              notes: eventData.notes || '',
            },
          },
          reminders: {
            useDefault: false,
            overrides: [
              { method: 'popup', minutes: 30 },
              { method: 'email', minutes: 1440 },
            ],
          },
        },
      });

      if (!response.data.id) {
        throw new Error('Google Calendar no retornó un ID de evento válido');
      }

      this.logger.log(`Evento creado en Google Calendar con ID: ${response.data.id}`);
      return response.data.id;
    } catch (error) {
      if (delegated && this.isRevokedTokenError(error)) {
        // Modo degradado: la cita se agenda sin sincronizar con Google Calendar
        this.notifyTokenRevoked(eventData.doctorEmail);
        return null;
      }
      this.logger.error(`Error al insertar evento en Google Calendar: ${(error as Error).message}`);
      throw new RpcException(`Error al crear cita en Google Calendar: ${(error as Error).message}`);
    }
  }

  async updateEventStatus(
    doctorEmail: string,
    eventId: string,
    status: 'CONFIRMED' | 'CANCELLED'
  ): Promise<void> {
    let delegated = false;
    try {
      const isConfirmed = status === 'CONFIRMED';
      const colorId = isConfirmed ? '10' : '11';
      const eventStatus = isConfirmed ? 'confirmed' : 'cancelled';

      const resolved = await this.getCalendarClient(doctorEmail);
      delegated = resolved.delegated;
      await resolved.client.events.patch({
        calendarId: doctorEmail,
        eventId,
        sendUpdates: 'none',
        requestBody: {
          colorId,
          status: eventStatus,
        },
      });

      this.logger.log(
        `Evento de Google Calendar ${eventId} actualizado a status=${eventStatus}, colorId=${colorId}`
      );
    } catch (error) {
      if (delegated && this.isRevokedTokenError(error)) {
        this.notifyTokenRevoked(doctorEmail);
        return;
      }
      this.logger.error(
        `Error al actualizar evento ${eventId} en Google Calendar: ${(error as Error).message}`
      );
      throw new RpcException(`Error al sincronizar con Google Calendar: ${(error as Error).message}`);
    }
  }
}

