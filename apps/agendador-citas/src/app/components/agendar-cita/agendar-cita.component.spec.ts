import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { MatDialog, MatDialogRef } from '@angular/material/dialog';
import { of } from 'rxjs';
import { ApiClientService } from '@nx-boilerplate/data-access';
import { AgendarModalComponent, AgendarModalResult } from '@nx-boilerplate/layouts';
import { AgendarCitaComponent } from './agendar-cita.component';
import { AppointmentLogicService } from '../../services/appointment-logic.service';

describe('AgendarCitaComponent', () => {
  let component: AgendarCitaComponent;
  let fixture: ComponentFixture<AgendarCitaComponent>;
  let appointmentLogic: AppointmentLogicService;
  let apiClientMock: {
    get: ReturnType<typeof vi.fn>;
    post: ReturnType<typeof vi.fn>;
  };

  beforeEach(async () => {
    apiClientMock = {
      get: vi.fn().mockImplementation((url: string) => {
        if (url === '/api/procedures') {
          return of({
            data: [
              {
                idProcedimiento: 'PROC-001',
                nombreProcedimiento: 'Consulta Dermatológica',
                valorStandar: 150000,
                duracionStandar: 30,
                medicosRelacionados: [],
              },
            ],
          });
        }
        if (url === '/api/doctors') {
          return of({
            data: [
              {
                cedula: '1001',
                nombres: 'Alejandro',
                apellidos: 'Morales Henao',
                email: 'alejandro@clinica.com',
                profesion: 'Medicina Estética',
              },
            ],
          });
        }
        // Simula procedimiento sin médicos asignados en /api/procedures/:id/doctors
        return of({ data: [] });
      }),
      post: vi.fn().mockReturnValue(of({ success: true, data: {} })),
    };

    await TestBed.configureTestingModule({
      imports: [AgendarCitaComponent],
      providers: [
        provideNoopAnimations(),
        { provide: ApiClientService, useValue: apiClientMock },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(AgendarCitaComponent);
    component = fixture.componentInstance;
    appointmentLogic = TestBed.inject(AppointmentLogicService);
    fixture.detectChanges();
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('debe mostrar el botón "Confirmación de cita" (y NO lista de espera) cuando viene con horario preseleccionado del Dashboard y abrir AgendarModalComponent al confirmar', () => {
    const dialog = fixture.debugElement.injector.get(MatDialog);
    const openSpy = vi.spyOn(dialog, 'open').mockReturnValue({
      afterClosed: () => of({ agendar: false } as AgendarModalResult),
    } as MatDialogRef<AgendarModalComponent, AgendarModalResult>);

    appointmentLogic.setPreselectedSlot({
      date: '2026-12-08',
      startTime: '2026-12-08T13:00:00.000Z',
      endTime: '2026-12-08T13:45:00.000Z',
      label: '08/12/2026 - 8:00 am',
      doctorCedula: '1001',
      doctorName: 'Dr(a). Alejandro Morales Henao',
      doctorEmail: 'alejandro@clinica.com',
    });

    component.step1Group.patchValue({ cedula: '12345678' });
    component.step2Group.patchValue({
      nombre: 'Laura',
      apellidos: 'Gomez',
      correo: 'laura@mail.com',
      indicativo: '+57',
      numeroCelular: '3001234567',
    });
    component.step3Group.patchValue({ procedimientoId: 'PROC-001' });
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.waitlist-card')).toBeNull();

    const confirmBtn = compiled.querySelector('.btn-agendar-preseleccion') as HTMLButtonElement;
    expect(confirmBtn).not.toBeNull();
    expect(confirmBtn.textContent).toContain('Confirmación de cita');

    confirmBtn.click();

    expect(openSpy).toHaveBeenCalledWith(
      AgendarModalComponent,
      expect.objectContaining({
        data: expect.objectContaining({
          title: 'Consulta Dermatológica',
          professional: 'Alejandro Morales Henao',
          dateRange: '08/12/2026 - 8:00 am',
          startTime: '2026-12-08T13:00:00.000Z',
          endTime: '2026-12-08T13:30:00.000Z',
          slotStatus: 'AVAILABLE',
        }),
      })
    );
  });
});
