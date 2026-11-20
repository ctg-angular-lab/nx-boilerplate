import { Injectable, computed, signal } from '@angular/core';
import {
  IAuthSessionResponse,
  IAuthUser,
  IAuthWorkspace,
  UserRole,
} from '@nx-boilerplate/api-interfaces';

export const SESSION_STORAGE_KEY = 'nx_clinic_session';

@Injectable({ providedIn: 'root' })
export class SessionStateService {
  readonly #session = signal<IAuthSessionResponse | null>(this.readSessionFromStorage());

  readonly session = this.#session.asReadonly();
  readonly currentUser = computed<IAuthUser | null>(() => this.#session()?.user ?? null);
  readonly currentWorkspace = computed<IAuthWorkspace | null>(
    () => this.#session()?.workspace ?? null
  );
  readonly consultorioId = computed<string | null>(
    () => this.#session()?.workspace.consultorioId ?? null
  );
  readonly nombreConsultorio = computed<string | null>(
    () => this.#session()?.workspace.nombre_consultorio ?? null
  );
  readonly accessToken = computed<string | null>(() => this.#session()?.accessToken ?? null);
  readonly isAuthenticated = computed<boolean>(() => !!this.#session()?.accessToken);
  readonly userRole = computed<UserRole | null>(() => this.#session()?.user.rol ?? null);
  readonly isSuperAdmin = computed<boolean>(() => this.userRole() === 'Super_Admin');

  /** true cuando un médico (Super_Admin o Medico_Afiliado) tiene el calendario desvinculado */
  readonly needsCalendarRelink = computed<boolean>(() => {
    const user = this.#session()?.user;
    return (
      !!user &&
      user.isCalendarLinked === false &&
      (user.rol === 'Super_Admin' || user.rol === 'Medico_Afiliado')
    );
  });

  setSession(data: IAuthSessionResponse): void {
    try {
      localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(data));
    } catch {
      // Ignorar si el almacenamiento local está restringido
    }
    this.#session.set(data);
  }

  /** Actualiza parcialmente usuario/workspace conservando el accessToken */
  patchSession(patch: {
    user?: Partial<IAuthUser>;
    workspace?: Partial<IAuthWorkspace>;
  }): void {
    const current = this.#session();
    if (!current) {
      return;
    }
    this.setSession({
      ...current,
      user: { ...current.user, ...patch.user },
      workspace: { ...current.workspace, ...patch.workspace },
    });
  }

  clearSession(): void {
    try {
      localStorage.removeItem(SESSION_STORAGE_KEY);
    } catch {
      // Ignorar si el almacenamiento local está restringido
    }
    this.#session.set(null);
  }

  private readSessionFromStorage(): IAuthSessionResponse | null {
    try {
      const raw = localStorage.getItem(SESSION_STORAGE_KEY);
      return raw ? (JSON.parse(raw) as IAuthSessionResponse) : null;
    } catch {
      return null;
    }
  }
}
