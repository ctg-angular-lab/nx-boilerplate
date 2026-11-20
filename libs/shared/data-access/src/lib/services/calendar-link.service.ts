import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map, tap } from 'rxjs';
import {
  IApiResponse,
  IAuthUser,
  IAuthWorkspace,
  IReauthorizeCalendarResponse,
} from '@nx-boilerplate/api-interfaces';
import { API_BASE_URL } from '../tokens/api-base-url.token';
import { GoogleOAuthService } from './google-oauth.service';
import { SessionStateService } from './session-state.service';

/**
 * Gestiona el estado de vinculación de Google Calendar:
 * refresco ligero de sesión, re-vinculación incremental y reintento OAuth.
 */
@Injectable({ providedIn: 'root' })
export class CalendarLinkService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = inject(API_BASE_URL);
  private readonly session = inject(SessionStateService);
  private readonly oauth = inject(GoogleOAuthService);

  private url(path: string): string {
    return `${this.baseUrl.replace(/\/+$/, '')}${path}`;
  }

  private unwrap<T>(res: T | IApiResponse<T>): T {
    if (res && typeof res === 'object' && 'data' in res) {
      const data = (res as IApiResponse<T>).data;
      if (data !== undefined) {
        return data as T;
      }
    }
    return res as T;
  }

  /** Re-consulta usuario/workspace vigentes (detecta revocaciones ocurridas en segundo plano) */
  refreshSession(): Observable<{ user: IAuthUser; workspace: IAuthWorkspace }> {
    return this.http
      .get<
        | { user: IAuthUser; workspace: IAuthWorkspace }
        | IApiResponse<{ user: IAuthUser; workspace: IAuthWorkspace }>
      >(this.url('/api/auth/session'))
      .pipe(
        map((res) => this.unwrap(res)),
        tap((fresh) =>
          this.session.patchSession({
            user: { isCalendarLinked: fresh.user.isCalendarLinked },
            workspace: fresh.workspace,
          })
        )
      );
  }

  /** Envía el code de la reautorización y actualiza la sesión local */
  reauthorize(code: string): Observable<IReauthorizeCalendarResponse> {
    return this.http
      .post<
        IReauthorizeCalendarResponse | IApiResponse<IReauthorizeCalendarResponse>
      >(this.url('/api/auth/google/reauthorize-calendar'), {
        code,
        redirectUri: `${window.location.origin}/login`,
      })
      .pipe(
        map((res) => this.unwrap(res)),
        tap((res) =>
          this.session.patchSession({ user: { isCalendarLinked: res.isCalendarLinked } })
        )
      );
  }

  /** Lanza el flujo OAuth incremental (prompt=consent) fijando la cuenta de la sesión */
  startRelink(returnUrl: string): void {
    this.oauth.start('reauthorize', {
      loginHint: this.session.currentUser()?.email,
      returnUrl,
    });
  }
}
