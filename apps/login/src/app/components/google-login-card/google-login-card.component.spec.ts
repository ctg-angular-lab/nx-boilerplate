import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Router } from '@angular/router';
import { GoogleLoginCardComponent } from './google-login-card.component';
import { AuthOnboardingService } from '../../services/auth-onboarding.service';

describe('GoogleLoginCardComponent', () => {
  let component: GoogleLoginCardComponent;
  let fixture: ComponentFixture<GoogleLoginCardComponent>;
  let authService: AuthOnboardingService;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [GoogleLoginCardComponent],
      providers: [
        AuthOnboardingService,
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: Router,
          useValue: { navigate: vi.fn() },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(GoogleLoginCardComponent);
    component = fixture.componentInstance;
    authService = TestBed.inject(AuthOnboardingService);
    fixture.detectChanges();
  });

  it('debe crearse correctamente', () => {
    expect(component).toBeTruthy();
  });

  it('debe invocar initiateGoogleLogin al hacer clic en el botón de Google', () => {
    const spy = vi.spyOn(authService, 'initiateGoogleLogin').mockImplementation(() => {});

    const button = fixture.nativeElement.querySelector('.google-btn') as HTMLButtonElement;
    expect(button).toBeTruthy();
    button.click();

    expect(spy).toHaveBeenCalled();
  });

  it('debe mostrar el banner de error cuando errorMessage tiene un valor', () => {
    authService.errorMessage.set('Error de prueba en el login');
    fixture.detectChanges();

    const banner = fixture.nativeElement.querySelector('.error-banner');
    expect(banner).toBeTruthy();
    expect(banner.textContent).toContain('Error de prueba en el login');
  });

  it('debe mostrar el estado de carga si flowStage es EXCHANGING_CODE', () => {
    authService.flowStage.set('EXCHANGING_CODE');
    fixture.detectChanges();

    const loadingState = fixture.nativeElement.querySelector('.loading-state');
    expect(loadingState).toBeTruthy();
    expect(loadingState.textContent).toContain('Verificando cuenta con Google');
  });
});
