import {
  Component,
  ChangeDetectionStrategy,
  inject,
  signal,
  viewChild,
  TemplateRef,
  computed,
  OnInit,
  OnDestroy,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute } from '@angular/router';
import {
  TabsCollectionComponent,
  TabItemConfig,
} from '@nx-boilerplate/layouts';
import { AgendarCitaComponent } from '../components/agendar-cita/agendar-cita.component';
import { CalendarioCitasComponent } from '../components/calendario-citas/calendario-citas.component';
import { ConfirmacionCitasComponent } from '../components/confirmacion-citas/confirmacion-citas.component';
import { AGENDADOR_TABS, AgendadorTabId } from '../models/booking.models';
import { AppointmentLogicService } from '../services/appointment-logic.service';
import { ConfirmacionCitasService } from '../services/confirmacion-citas.service';

@Component({
  selector: 'app-agendador-citas-entry',
  standalone: true,
  imports: [
    CommonModule,
    TabsCollectionComponent,
    AgendarCitaComponent,
    CalendarioCitasComponent,
    ConfirmacionCitasComponent,
  ],
  templateUrl: './remote-entry.component.html',
  styleUrl: './remote-entry.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RemoteEntryComponent implements OnInit, OnDestroy {
  protected readonly appointmentLogic = inject(AppointmentLogicService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly confirmacionService = inject(ConfirmacionCitasService);

  ngOnInit(): void {
    this.resetBookingFlow();

    const queryParamMap = this.route?.snapshot?.queryParamMap;
    const dateParam = queryParamMap?.get('date');
    const tabParam = queryParamMap?.get('tab');

    if (tabParam === 'confirmacion') {
      if (dateParam) {
        this.confirmacionService.setSelectedDate(dateParam);
      }
      this.appointmentLogic.setActiveTab(AGENDADOR_TABS.CONFIRMATION);
      return;
    }

    const startTimeParam = queryParamMap?.get('startTime') ?? queryParamMap?.get('time');
    const endTimeParam = queryParamMap?.get('endTime');
    const labelParam = queryParamMap?.get('label');
    const doctorCedulaParam = queryParamMap?.get('doctorCedula');
    const doctorNameParam = queryParamMap?.get('doctorName');
    const doctorEmailParam = queryParamMap?.get('doctorEmail');

    if (dateParam && (startTimeParam || labelParam)) {
      const [year, month, day] = dateParam.split('-');
      const fallbackLabel =
        year && month && day
          ? startTimeParam
            ? `${day}/${month}/${year} - ${startTimeParam}`
            : `${day}/${month}/${year}`
          : dateParam;

      this.appointmentLogic.setPreselectedSlot({
        date: dateParam,
        startTime: startTimeParam || '',
        ...(endTimeParam ? { endTime: endTimeParam } : {}),
        label: labelParam || fallbackLabel,
        ...(doctorCedulaParam ? { doctorCedula: doctorCedulaParam } : {}),
        ...(doctorNameParam ? { doctorName: doctorNameParam } : {}),
        ...(doctorEmailParam ? { doctorEmail: doctorEmailParam } : {}),
      });
    } else if (dateParam) {
      this.confirmacionService.setSelectedDate(dateParam);
    }
  }

  ngOnDestroy(): void {
    this.resetBookingFlow();
  }

  private resetBookingFlow(): void {
    this.appointmentLogic.setActiveTab(AGENDADOR_TABS.FORM);
    this.appointmentLogic.clearBookingContext();
    this.appointmentLogic.clearPreselectedSlot();
  }

  // Query Signals de los ng-template proyectados en la vista
  private readonly appointmentTpl =
    viewChild<TemplateRef<void>>('appointmentTab');
  private readonly calendarTpl = viewChild<TemplateRef<void>>('calendarTab');
  private readonly confirmationTpl =
    viewChild<TemplateRef<void>>('confirmationTab');

  /**
   * Sincroniza la pestaña activa con el servicio de orquestación
   */
  onActiveTabChange(id: string | number | undefined): void {
    if (typeof id === 'number') {
      const targetTab = id as AgendadorTabId;
      if (targetTab !== AGENDADOR_TABS.CALENDAR && this.appointmentLogic.isBookingMode()) {
        this.appointmentLogic.clearBookingContext();
      }
      this.appointmentLogic.setActiveTab(targetTab);
    }
  }

  /**
   * Estado base reactivo de configuración de pestañas
   */
  private readonly rawTabs = signal<Omit<TabItemConfig, 'contentTemplate'>[]>([
    {
      id: AGENDADOR_TABS.FORM,
      label: 'Agendar Cita',
      icon: 'calendar_add_on',
      disabled: false,
    },
    {
      id: AGENDADOR_TABS.CALENDAR,
      label: 'Calendario',
      icon: 'dataset',
      disabled: false,
    },
    {
      id: AGENDADOR_TABS.CONFIRMATION,
      label: 'Confirmación de Citas',
      icon: 'fact_check',
      disabled: false,
    },
  ]);

  /**
   * Signal computado puro para enlazar cada TemplateRef al Tab correspondiente
   */
  readonly tabs = computed<TabItemConfig[]>(() => {
    const raw = this.rawTabs();
    const templates = [
      this.appointmentTpl(),
      this.calendarTpl(),
      this.confirmationTpl(),
    ];

    return raw.map((tab, index) => ({
      ...tab,
      contentTemplate: templates[index],
    }));
  });
}
