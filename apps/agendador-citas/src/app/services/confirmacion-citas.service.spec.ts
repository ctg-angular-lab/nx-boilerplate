import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { ApiClientService, SessionStateService } from '@nx-boilerplate/data-access';
import { ConfirmacionCitasService } from './confirmacion-citas.service';
import { IAppointmentDashboard } from '@nx-boilerplate/api-interfaces';

describe('ConfirmacionCitasService - Memory Cleanup on LogOut', () => {
  let service: ConfirmacionCitasService;
  let sessionState: SessionStateService;
  let apiClientMock: {
    get: ReturnType<typeof vi.fn>;
    patch: ReturnType<typeof vi.fn>;
    post: ReturnType<typeof vi.fn>;
  };

  const mockAppointment: IAppointmentDashboard = {
    appointmentId: 'APT-100',
    patientNationalId: '12345678',
    patientFullName: 'Carlos Gomez',
    patientPhone: '3001234567',
    doctorCedula: '98765432',
    doctorFullName: 'Dra. Botero',
    doctorEmail: 'dra.botero@gmail.com',
    procedureId: 'PROC-001',
    procedureName: 'Valoración',
    appointmentDate: '2026-11-21',
    startTime: '09:00',
    endTime: '09:30',
    status: 'TENTATIVE',
    notes: 'Prueba',
    contactCount: 0,
    googleCalendarEventId: 'evt-100',
  };

  beforeEach(() => {
    localStorage.clear();

    apiClientMock = {
      get: vi.fn().mockReturnValue(of({ success: true, data: [mockAppointment] })),
      patch: vi.fn().mockReturnValue(of({ success: true, data: {} })),
      post: vi.fn().mockReturnValue(of({ success: true, data: {} })),
    };

    TestBed.configureTestingModule({
      providers: [
        ConfirmacionCitasService,
        { provide: ApiClientService, useValue: apiClientMock },
      ],
    });

    service = TestBed.inject(ConfirmacionCitasService);
    sessionState = TestBed.inject(SessionStateService);
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('debe limpiar las citas en memoria, filtros y errores al emitir loggedOut$', () => {
    // 1. Simular carga de citas y filtros
    service.setSearchQuery('Carlos');
    service.setSelectedStatus('CONFIRMED');

    expect(service.searchQuery()).toBe('Carlos');
    expect(service.selectedStatus()).toBe('CONFIRMED');

    // 2. Disparar logout
    sessionState.clearSession();

    // 3. Verificar purga en memoria
    expect(service.dailyAppointments()).toEqual([]);
    expect(service.searchQuery()).toBe('');
    expect(service.selectedStatus()).toBe('TENTATIVE');
    expect(service.error()).toBeNull();
    expect(service.isLoadingDashboard()).toBe(false);
  });
});
