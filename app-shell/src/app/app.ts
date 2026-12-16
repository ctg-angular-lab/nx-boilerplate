import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterOutlet } from '@angular/router';
import { MAT_ICON_DEFAULT_OPTIONS } from '@angular/material/icon';
import { SessionStateService } from '@nx-boilerplate/data-access';
import { OAUTH_STATE_KEY, RELINK_DISMISSED_KEY } from './layout/shell-layout.component';

export { OAUTH_STATE_KEY, RELINK_DISMISSED_KEY };

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet],
  providers: [
    {
      provide: MAT_ICON_DEFAULT_OPTIONS,
      useValue: { fontSet: 'material-symbols-outlined' },
    },
  ],
  selector: 'app-root',
  templateUrl: './app.html',
})
export class App {
  private readonly router = inject(Router);
  private readonly sessionState = inject(SessionStateService);
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    // Sincronización Cross-Tab y reacción global a deslogueos remotos
    this.sessionState.loggedOut$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        try {
          sessionStorage.removeItem(RELINK_DISMISSED_KEY);
          sessionStorage.removeItem(OAUTH_STATE_KEY);
        } catch {
          // Entorno sin acceso a sessionStorage
        }
        if (!this.router.url.startsWith('/login')) {
          this.router.navigate(['/login'], { replaceUrl: true });
        }
      });
  }
}
