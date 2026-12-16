import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { afterEach, describe, it, expect, vi } from 'vitest';
import { AgendarModalComponent } from './agendar-modal.component';
import { AgendarModalData } from '../models/agendar-modal.models';

describe('AgendarModalComponent (Estados CONFIRMED vs TENTATIVE)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  const baseConfirmedData: AgendarModalData = {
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
  };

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

  it('debe aplicar la clase --confirmed (sin --tentative), ícono check_circle, subtítulo "Cita confirmada" y habilitar "Iniciar Historia" dentro de [startTime, endTime]', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-11T13:15:00.000Z')); // 08:15 AM COT

    const fixture = await createComponent({
      ...baseConfirmedData,
      startTime: '2026-12-11T13:00:00.000Z', // 08:00 AM COT
      endTime: '2026-12-11T13:30:00.000Z', // 08:30 AM COT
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
    expect(startHistoryBtn.disabled).toBe(false);
    expect(el.querySelector('.modal-actions .cancel-btn')).toBeNull();

    const dialogRef = TestBed.inject(MatDialogRef);
    startHistoryBtn.click();
    expect(dialogRef.close).toHaveBeenCalledWith({ agendar: false, startHistory: true });
    fixture.destroy();
  });

  it('debe deshabilitar "Iniciar Historia" cuando la hora actual está antes de startTime o después de endTime', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-11T12:59:00.000Z')); // 07:59 AM COT (antes)

    const fixtureBefore = await createComponent({
      ...baseConfirmedData,
      startTime: '2026-12-11T13:00:00.000Z',
      endTime: '2026-12-11T13:30:00.000Z',
    });

    const btnBefore = fixtureBefore.nativeElement.querySelector(
      '.start-history-btn'
    ) as HTMLButtonElement;
    expect(btnBefore.disabled).toBe(true);

    const dialogRefBefore = TestBed.inject(MatDialogRef);
    fixtureBefore.componentInstance.onStartHistory();
    expect(dialogRefBefore.close).not.toHaveBeenCalled();
    fixtureBefore.destroy();

    vi.setSystemTime(new Date('2026-12-11T13:31:00.000Z')); // 08:31 AM COT (después)

    const fixtureAfter = await createComponent({
      ...baseConfirmedData,
      startTime: '2026-12-11T13:00:00.000Z',
      endTime: '2026-12-11T13:30:00.000Z',
    });

    const btnAfter = fixtureAfter.nativeElement.querySelector(
      '.start-history-btn'
    ) as HTMLButtonElement;
    expect(btnAfter.disabled).toBe(true);
    fixtureAfter.destroy();
  });

  it('debe deshabilitar "Iniciar Historia" si no se proporcionan startTime o endTime válidos', async () => {
    const fixture = await createComponent({
      ...baseConfirmedData,
      startTime: null,
      endTime: null,
    });

    const startHistoryBtn = fixture.nativeElement.querySelector(
      '.start-history-btn'
    ) as HTMLButtonElement;
    expect(startHistoryBtn.disabled).toBe(true);
    fixture.destroy();
  });

  it('debe actualizar el estado de "Iniciar Historia" en tiempo real (cada 5s) al entrar y salir del rango [startTime, endTime]', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-11T12:59:57.000Z')); // 3s antes del inicio

    const fixture = await createComponent({
      ...baseConfirmedData,
      startTime: '2026-12-11T13:00:00.000Z',
      endTime: '2026-12-11T13:00:20.000Z',
    });

    const startHistoryBtn = fixture.nativeElement.querySelector(
      '.start-history-btn'
    ) as HTMLButtonElement;
    expect(startHistoryBtn.disabled).toBe(true);

    // Avanza 5s -> 13:00:02 (dentro del rango)
    vi.advanceTimersByTime(5_000);
    fixture.detectChanges();
    expect(startHistoryBtn.disabled).toBe(false);

    // Avanza 20s -> 13:00:22 (fuera del rango)
    vi.advanceTimersByTime(20_000);
    fixture.detectChanges();
    expect(startHistoryBtn.disabled).toBe(true);

    fixture.destroy();
  });

  it('debe soportar fallback de formato HH:mm evaluado en el horario local del navegador', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 11, 8, 5, 0)); // 08:05 hora local del navegador

    const fixture = await createComponent({
      ...baseConfirmedData,
      startTime: '08:00',
      endTime: '08:30',
    });

    const startHistoryBtn = fixture.nativeElement.querySelector(
      '.start-history-btn'
    ) as HTMLButtonElement;
    expect(startHistoryBtn.disabled).toBe(false);
    fixture.destroy();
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
    expect(el.querySelector('.modal-subtitle')?.textContent?.trim()).toBe(
      'Cita pendiente de Confirmacion'
    );
    expect(el.querySelector('.header-icon-badge mat-icon')?.textContent?.trim()).toBe('schedule');
    expect(el.querySelector('.patient-confirm-btn')).not.toBeNull();
    expect(el.querySelector('.start-history-btn')).toBeNull();
    expect(el.querySelector('.modal-actions .cancel-btn')?.textContent?.trim()).toBe('Cerrar');
    fixture.destroy();
  });
});
