import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, it, expect, beforeEach } from 'vitest';
import { BreadcrumbsComponent } from './breadcrumbs.component';
import { BreadcrumbItem } from '../models/breadcrumbs.models';

describe('BreadcrumbsComponent', () => {
  let fixture: ComponentFixture<BreadcrumbsComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [BreadcrumbsComponent],
      providers: [provideRouter([])],
    }).compileComponents();

    fixture = TestBed.createComponent(BreadcrumbsComponent);
  });

  it('debe renderizar enlaces navegables para segmentos previos, ícono chevron_right y aria-current="page" en el último elemento', () => {
    const items: BreadcrumbItem[] = [
      { label: 'Clínica Botero', route: '/dashboard' },
      { label: 'Agendador de Citas', route: '/agendador-citas' },
    ];
    fixture.componentRef.setInput('items', items);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const nav = el.querySelector('nav.breadcrumbs');
    expect(nav).not.toBeNull();
    expect(nav?.getAttribute('aria-label')).toBe('Ruta de navegación');

    const link = el.querySelector('a.breadcrumbs__link') as HTMLAnchorElement;
    expect(link).not.toBeNull();
    expect(link.textContent?.trim()).toBe('Clínica Botero');
    expect(link.getAttribute('href')).toBe('/dashboard');

    const separators = el.querySelectorAll('.breadcrumbs__separator');
    expect(separators.length).toBe(1);
    expect(separators[0].textContent?.trim()).toBe('chevron_right');

    const current = el.querySelector('.breadcrumbs__current') as HTMLElement;
    expect(current).not.toBeNull();
    expect(current.textContent?.trim()).toBe('Agendador de Citas');
    expect(current.getAttribute('aria-current')).toBe('page');
  });

  it('no debe renderizar <nav> cuando la lista de items está vacía', () => {
    fixture.componentRef.setInput('items', []);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('nav.breadcrumbs')).toBeNull();
  });

  it('debe soportar múltiples niveles jerárquicos y separador configurable', () => {
    const items: BreadcrumbItem[] = [
      { label: 'Clínica Botero', route: '/dashboard' },
      { label: 'Historial de Pacientes', route: '/historial-pacientes' },
      { label: 'Detalle Clínico' },
    ];
    fixture.componentRef.setInput('items', items);
    fixture.componentRef.setInput('separatorIcon', 'arrow_forward_ios');
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const links = el.querySelectorAll('a.breadcrumbs__link');
    expect(links.length).toBe(2);
    expect(el.querySelectorAll('.breadcrumbs__separator').length).toBe(2);
    expect(el.querySelector('.breadcrumbs__separator')?.textContent?.trim()).toBe(
      'arrow_forward_ios'
    );
    expect(el.querySelector('.breadcrumbs__current')?.textContent?.trim()).toBe('Detalle Clínico');
  });
});
