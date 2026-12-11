import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { describe, it, expect, vi } from 'vitest';
import { AgendarModalComponent } from './agendar-modal.component';
import { AgendarModalData } from '../models/agendar-modal.models';

describe('AgendarModalComponent (Estados CONFIRMED vs TENTATIVE)', () => {
  const createComponent = async (data: AgendarModalData) => {
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [AgendarModalComponent],
      providers: [
        { provide: MatDialogRef, useValue: { close: vi.fn() } },
        { provide: MAT_DIALOG_DATA, useValue: data },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(AgendarModalComponent);
    fixture.detectChanges();
    return fixture;
  };

  it('debe aplicar la clase --confirmed (sin --tentative), ícono check_circle y subtítulo "Cita confirmada" cuando slotStatus es CONFIRMED', async () => {
    const fixture = await createComponent({
      title: 'Consulta General',
      professional: 'Dr(a). Alejandro Morales Henao',
      dateRange: 'Viernes 11 dic | 08:00 - 08:30',
      isTentativeView: true,
      slotStatus: 'CONFIRMED',
      patient: {
        nombre: 'Marcela',
        apellidos: 'Tabares Garcia',
        cedula: '12345678',
        correo: 'marcetg85@gmail.com',
        celular: '+573206134238',
      },
    });

    const el = fixture.nativeElement as HTMLElement;
    const container = el.querySelector('.agendar-modal-container');
    expect(container?.classList.contains('agendar-modal-container--confirmed')).toBe(true);
    expect(container?.classList.contains('agendar-modal-container--tentative')).toBe(false);
    expect(el.querySelector('.modal-subtitle')?.textContent?.trim()).toBe('Cita confirmada');
    expect(el.querySelector('.header-icon-badge mat-icon')?.textContent?.trim()).toBe('check_circle');
    expect(el.querySelector('.patient-confirm-btn')).toBeNull();

    const startHistoryBtn = el.querySelector('.start-history-btn') as HTMLButtonElement;
    expect(startHistoryBtn).not.toBeNull();
    expect(startHistoryBtn.textContent).toContain('Iniciar Historia');
    expect(el.querySelector('.modal-actions .cancel-btn')).toBeNull();

    const dialogRef = TestBed.inject(MatDialogRef);
    startHistoryBtn.click();
    expect(dialogRef.close).toHaveBeenCalledWith({ agendar: false, startHistory: true });
  });

  it('debe conservar intacta la clase --tentative (sin --confirmed), ícono schedule y botón "Confirmar cita" cuando slotStatus es TENTATIVE', async () => {
    const fixture = await createComponent({
      title: 'Toxina Botulínica',
      professional: 'Dr(a). Alejandro Morales Henao',
      dateRange: 'Viernes 11 dic | 10:00 - 10:45',
      isTentativeView: true,
      slotStatus: 'TENTATIVE',
      patient: {
        nombre: 'Elena',
        apellidos: 'Castro',
        cedula: '778899',
        correo: 'elena@mail.com',
        celular: '3004445566',
      },
    });

    const el = fixture.nativeElement as HTMLElement;
    const container = el.querySelector('.agendar-modal-container');
    expect(container?.classList.contains('agendar-modal-container--tentative')).toBe(true);
    expect(container?.classList.contains('agendar-modal-container--confirmed')).toBe(false);
    expect(el.querySelector('.modal-subtitle')?.textContent?.trim()).toBe('Cita pendiente de Confirmacion');
    expect(el.querySelector('.header-icon-badge mat-icon')?.textContent?.trim()).toBe('schedule');
    expect(el.querySelector('.patient-confirm-btn')).not.toBeNull();
    expect(el.querySelector('.start-history-btn')).toBeNull();
    expect(el.querySelector('.modal-actions .cancel-btn')?.textContent?.trim()).toBe('Cerrar');
  });
});
