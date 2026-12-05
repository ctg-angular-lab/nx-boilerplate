import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { ApiClientService, SessionStateService } from '@nx-boilerplate/data-access';
import { AGENDADOR_TABS } from '../models/booking.models';
import { AppointmentLogicService } from './appointment-logic.service';
import { IPatientHistory } from '@nx-boilerplate/api-interfaces';

describe('AppointmentLogicService - Memory Cleanup on LogOut', () => {
  let service: AppointmentLogicService;
  let sessionState: SessionStateService;
  let apiClientMock: {
    get: ReturnType<typeof vi.fn>;
    post: ReturnType<typeof vi.fn>;
  };

  const mockPatient: IPatientHistory = {
    cedula: '12345678',
    nombre: 'Carlos',
    apellidos: 'Perez',
    correo: 'carlos@example.com',
    celular: '3001234567',
    fecha_nacimiento: '1985-01-01',
    sexo: 'Masculino',
    estado_civil: 'Soltero(a)',
    ocupacion: 'Ingeniero',
    direccion_residencia: 'Calle 10 # 20-30',
    tipo_vinculacion: 'Cotizante',
    es_menor_de_edad: false,
    ultimosProcedimientos: [],
  };

  beforeEach(() => {
    localStorage.clear();

    apiClientMock = {
      get: vi.fn().mockReturnValue(of({ success: true, data: [] })),
      post: vi.fn().mockReturnValue(of({ success: true, data: {} })),
    };

    TestBed.configureTestingModule({
      providers: [
        AppointmentLogicService,
        { provide: ApiClientService, useValue: apiClientMock },
      ],
    });

    service = TestBed.inject(AppointmentLogicService);
    sessionState = TestBed.inject(SessionStateService);
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('debe limpiar las señales clínicas, de booking y restablecer la pestaña a FORM al emitir loggedOut$', () => {
    // 1. Simular estado activo
    service.setActiveTab(AGENDADOR_TABS.CALENDAR);
    service.startBookingFlow({
      patient: mockPatient,
      procedure: {
        idProcedimiento: 'PROC-001',
        nombreProcedimiento: 'Consulta Dermatológica',
        valorStandar: 150000,
        duracionStandar: 30,
        medicosRelacionados: ['1234'],
      },
      doctor: {
        cedula: '1234',
        nombre_completo: 'Dra. Botero',
        email: 'botero@clinic.com',
      },
    });

    expect(service.activeTab()).toBe(AGENDADOR_TABS.CALENDAR);
    expect(service.bookingContext()).not.toBeNull();
    expect(service.isBookingMode()).toBe(true);

    // 2. Disparar evento de cierre de sesión
    sessionState.clearSession();

    // 3. Verificar que resetState() restablezca todos los datos a su valor inicial
    expect(service.activeTab()).toBe(AGENDADOR_TABS.FORM);
    expect(service.bookingContext()).toBeNull();
    expect(service.isBookingMode()).toBe(false);
    expect(service.patientHistory()).toBeNull();
    expect(service.weekDays()).toEqual([]);
    expect(service.activeProfessional()).toBeNull();
    expect(service.availableProfessionals()).toEqual([]);
    expect(service.currentWeekOffset()).toBe(0);
    expect(service.calendarError()).toBeNull();
  });
});
