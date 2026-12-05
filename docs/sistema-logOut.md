# Sistema de Cierre de Sesión (LogOut)

> **Ficha Técnica del Módulo**  
> * **Ubicación en Monorepo:** Transversal  
>   * **Frontend Host:** `app-shell/src/app/`  
>   * **Microfrontends (MFEs):** `apps/agendador-citas/`, `apps/historial-pacientes/`, `apps/lista-profesionales/`, `apps/procedimientos-medicos/`  
>   * **Capa Compartida Data-Access:** `libs/shared/data-access/src/lib/services/`, `libs/shared/data-access/src/lib/interceptors/`, `libs/shared/data-access/src/lib/guards/`  
>   * **Backend API Gateway:** `services/api-gateway/src/controllers/auth.controller.ts`, `services/api-gateway/src/guards/jwt-auth.guard.ts`, `services/api-gateway/src/interceptors/no-cache.interceptor.ts`, `services/api-gateway/src/services/token-blacklist.service.ts`  
>   * **Microservicios AMQP:** `services/procedures-service/src/controllers/auth-message.controller.ts`  
>   * **Contratos y DTOs:** `@nx-boilerplate/shared-dtos` (`UserLoggedOutEventDto`), `@nx-boilerplate/api-interfaces`  
> * **Tipo de Módulo:** Feature Arquitectónica Integral (Frontend Reactivo + Revocación Centralizada Redis + Guard de Seguridad + Prevención de Caché + Cancelación en Vuelo + Limpieza SSOT en Memoria + Auditoría RabbitMQ)  
> * **Tags Nx (`project.json`):** `["scope:shared", "type:data-access"]`, `["scope:frontend", "type:app"]`, `["scope:backend", "type:service"]`  
> * **Estado:** **Activo y Robusto (End-to-End Enterprise Grade)**  
> * **Documentos Relacionados:** [`00-api-gateway.md`](./documentacion-back/00-api-gateway.md), [`04-auth-sesion-multi-tenant.md`](./documentacion-back/04-auth-sesion-multi-tenant.md), [`app-shell.md`](./documentacion-front/app-shell.md), [`login.md`](./documentacion-front/login.md)

---

## 1. Propósito y Resumen Ejecutivo

El **Sistema de Cierre de Sesión (LogOut)** garantiza la terminación segura, exhaustiva e inmediata de la sesión activa en el ecosistema monorepo Nx. Su arquitectura combina **seis líneas de defensa**:

1. **Llamada de Revocación en Servidor con Orden Seguro:** Dispara primero `POST /api/auth/logout` mientras la sesión y las cabeceras `Authorization: Bearer <token>` continúan activas, registrando el hash SHA-256 del token en la lista negra de Redis con TTL dinámico.
2. **Resiliencia ante Fallos de Red (`finalize`):** Aunque la llamada HTTP a `/auth/logout` falle o se agote por timeout, el bloque `finalize()` garantiza la ejecución irrevocable de la purga local.
3. **Destrucción del Estado Central y Persistencia:** Remueve `nx_clinic_session` de `localStorage`, limpia `calendar_relink_dismissed` y `oauth_state` de `sessionStorage`, restablece `#session` a `null` y emite en el bus reactivo `sessionState.loggedOut$`.
4. **Cancelación Automática de Peticiones en Vuelo:** El interceptor `sessionTokenInterceptor` cancela inmediatamente mediante `takeUntil(sessionState.loggedOut$)` cualquier consulta clínica en curso, liberando conexiones HTTP.
5. **Purga Profunda de Señales en Servicios SSOT de los MFEs:** Como los servicios `providedIn: 'root'` persisten en memoria en aplicaciones Microfrontend, cada servicio de dominio (`AppointmentLogicService`, `ConfirmacionCitasService`, `HistorialPacientesService`, `ProfesionalesAdminService`, `ProcedimientosAdminService`) escucha `loggedOut$` y ejecuta `resetState()`, limpiando expedientes, citas y catálogos en memoria.
6. **Protección Declarativa de Navegación y Captura Centralizada 401:**
   * [`authGuard`](file:///Users/usuario/Desktop/nx-boilerplate/libs/shared/data-access/src/lib/guards/auth.guard.ts) intercepta accesos no autenticados en el Angular Router y redirige hacia `/login`.
   * [`authErrorInterceptor`](file:///Users/usuario/Desktop/nx-boilerplate/libs/shared/data-access/src/lib/interceptors/auth-error.interceptor.ts) captura cualquier respuesta `401 Unauthorized` de la API, purga la sesión y reconduce a `/login` con `{ replaceUrl: true }`.
   * [`NoCacheInterceptor`](file:///Users/usuario/Desktop/nx-boilerplate/services/api-gateway/src/interceptors/no-cache.interceptor.ts) en el API Gateway inyecta cabeceras `no-store, no-cache` para evitar que datos clínicos protegidos queden en el historial del navegador.

---

## 2. Diagrama Global de Arquitectura y Secuencia (Orden Seguro)

```mermaid
sequenceDiagram
    autonumber
    actor Usuario as Médico / Administrador
    participant HostUI as App Shell Toolbar (:4200)
    participant ShellComp as App Component (app.ts)
    participant ApiClient as ApiClientService (:3000)
    participant Redis as Redis Cache (auth:blacklist)
    participant RMQ as RabbitMQ (procedures_queue)
    participant ProcSvc as procedures-service (:auth.user-logged-out)
    participant SessionSvc as SessionStateService (data-access)
    participant Storage as Browser Storage (local/sessionStorage)
    participant Interceptor as sessionTokenInterceptor
    participant MFEs as Servicios SSOT de MFEs (Memoria)
    participant Router as Angular Router

    Usuario->>HostUI: Clic en botón "Cerrar sesión"
    HostUI->>ShellComp: logout() [isLoggingOut() = true, botón deshabilitado]
    
    rect rgb(255, 245, 238)
        note over ShellComp,ProcSvc: 1. Revocación en Servidor y Auditoría (Token Bearer Aún Activo)
        ShellComp->>ApiClient: POST /api/auth/logout (Authorization: Bearer <token>)
        ApiClient->>Redis: SET auth:blacklist:<sha256> 1 EX ttlSeconds
        ApiClient->>RMQ: client.emit('auth.user-logged-out', UserLoggedOutEventDto)
        RMQ-->>ProcSvc: Registro de auditoría asíncrono
        ApiClient-->>ShellComp: 200 OK (o fallback tolerante con catchError)
    end

    rect rgb(240, 248, 255)
        note over ShellComp,Storage: 2. Bloque finalize() - Purga de Almacenamiento Local
        ShellComp->>Storage: sessionStorage.removeItem('calendar_relink_dismissed')
        ShellComp->>Storage: sessionStorage.removeItem('oauth_state')
        ShellComp->>SessionSvc: clearSession()
        SessionSvc->>Storage: localStorage.removeItem('nx_clinic_session')
        SessionSvc->>SessionSvc: this.#session.set(null)
        SessionSvc->>SessionSvc: this.#loggedOut$.next()
    end

    rect rgb(245, 255, 245)
        note over SessionSvc,MFEs: 3. Cascada Reactiva de Cancelación y Limpieza en Memoria
        SessionSvc-->>Interceptor: loggedOut$ -> Cancela peticiones en vuelo (takeUntil)
        SessionSvc-->>MFEs: loggedOut$ -> resetState() en agendador, historial, profesionales y procedimientos
        MFEs->>MFEs: Restablece todas las señales clínicas a [], null y pestaña inicial
    end

    rect rgb(255, 235, 235)
        note over ShellComp,Router: 4. Redirección Protegida
        ShellComp->>ShellComp: isLoggingOut.set(false)
        ShellComp->>Router: navigate(['/login'], { replaceUrl: true })
    end
```

---

## 3. Detalle de Implementación por Capas

### 3.1 Disparador en Capa de Presentación ([`app-shell/src/app/app.html`](file:///Users/usuario/Desktop/nx-boilerplate/app-shell/src/app/app.html))

El botón de cierre de sesión reside en la barra de navegación principal (`MatToolbar`), condicionado por `isAuthenticated()` y protegido contra clics concurrentes mediante `[disabled]="isLoggingOut()"`:

```html
@if (isAuthenticated()) {
  @if (needsCalendarRelink()) {
    <button mat-stroked-button class="login-action-btn" (click)="relinkCalendar()">
      <mat-icon>event_busy</mat-icon>
      <span>Calendario desvinculado</span>
    </button>
  }
  <div class="user-info">
    <span class="workspace-badge">{{ currentWorkspace()?.consultorioId }}</span>
    <span class="user-name">{{ currentUser()?.nombre_completo || currentUser()?.email }}</span>
  </div>
  <button mat-icon-button (click)="logout()" [disabled]="isLoggingOut()" title="Cerrar sesión" aria-label="Cerrar sesión">
    <mat-icon>logout</mat-icon>
  </button>
} @else {
  <a mat-stroked-button routerLink="/login" class="login-action-btn">
    <mat-icon>login</mat-icon>
    <span>Iniciar Sesión</span>
  </a>
}
```

### 3.2 Controlador del Host ([`app-shell/src/app/app.ts`](file:///Users/usuario/Desktop/nx-boilerplate/app-shell/src/app/app.ts))

Orquesta la reacción a eventos remotos de cierre de sesión y el flujo de logout en orden seguro:

```typescript
export const RELINK_DISMISSED_KEY = 'calendar_relink_dismissed';
export const OAUTH_STATE_KEY = 'oauth_state';

// En el constructor: Sincronización Cross-Tab y reacción reactiva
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

// Método logout() con orden seguro de 4 pasos
logout(): void {
  if (this.isLoggingOut()) {
    return;
  }
  this.isLoggingOut.set(true);

  // 1. Llamar PRIMERO a POST /api/auth/logout mientras sessionTokenInterceptor aún tiene el Bearer token
  this.apiClient
    .post('/api/auth/logout', {})
    .pipe(
      catchError(() => of(null)),
      finalize(() => {
        // 2. Limpiar claves transitorias de sessionStorage
        try {
          sessionStorage.removeItem(RELINK_DISMISSED_KEY);
          sessionStorage.removeItem(OAUTH_STATE_KEY);
        } catch {
          // Entorno sin acceso a sessionStorage
        }
        // 3. Limpiar sesión local (dispara loggedOut$ y limpia localStorage)
        this.sessionState.clearSession();
        this.isLoggingOut.set(false);
        // 4. Redirigir reemplazando el historial para bloquear el botón Atrás
        this.router.navigate(['/login'], { replaceUrl: true });
      })
    )
    .subscribe();
}
```

### 3.3 Servicio de Estado de Sesión y Sincronización Cross-Tab ([`session-state.service.ts`](file:///Users/usuario/Desktop/nx-boilerplate/libs/shared/data-access/src/lib/services/session-state.service.ts))

Escucha activamente el evento `storage` de la Web API para propagar el cierre de sesión en tiempo real a todas las pestañas abiertas:

```typescript
export const SESSION_STORAGE_KEY = 'nx_clinic_session';

@Injectable({ providedIn: 'root' })
export class SessionStateService {
  readonly #destroyRef = inject(DestroyRef);
  readonly #session = signal<IAuthSessionResponse | null>(this.readSessionFromStorage());

  readonly #loggedOut$ = new Subject<void>();
  readonly loggedOut$ = this.#loggedOut$.asObservable();

  constructor() {
    if (typeof window !== 'undefined') {
      fromEvent<StorageEvent>(window, 'storage')
        .pipe(takeUntilDestroyed(this.#destroyRef))
        .subscribe((event) => {
          // Si otra pestaña eliminó la sesión, sincroniza localmente sin redundancia de I/O
          if (
            (event.key === SESSION_STORAGE_KEY && event.newValue === null) ||
            event.key === null
          ) {
            if (this.#session() !== null) {
              this.clearSession({ removeStorage: false });
            }
          }
          // Si otra pestaña inició sesión, sincroniza el nuevo token
          else if (event.key === SESSION_STORAGE_KEY && event.newValue) {
            try {
              const updated = JSON.parse(event.newValue) as IAuthSessionResponse;
              this.#session.set(updated);
            } catch {
              // Ignorar payload no serializable
            }
          }
        });
    }
  }

  clearSession(options: { removeStorage?: boolean } = { removeStorage: true }): void {
    if (options.removeStorage !== false) {
      try {
        localStorage.removeItem(SESSION_STORAGE_KEY);
      } catch {
        // Almacenamiento restringido
      }
    }
    this.#session.set(null);
    this.#loggedOut$.next();
  }
}
```

### 3.4 Interceptor de Cancelación en Vuelo ([`session-token.interceptor.ts`](file:///Users/usuario/Desktop/nx-boilerplate/libs/shared/data-access/src/lib/interceptors/session-token.interceptor.ts))

```typescript
export const sessionTokenInterceptor: HttpInterceptorFn = (req, next) => {
  const sessionState = inject(SessionStateService);
  const token = sessionState.accessToken();
  const consultorioId = sessionState.consultorioId();

  let headers = req.headers;
  if (token && !headers.has('Authorization')) {
    headers = headers.set('Authorization', `Bearer ${token}`);
  }
  if (consultorioId && !headers.has('X-Consultorio-Id')) {
    headers = headers.set('X-Consultorio-Id', consultorioId);
  }

  const modifiedReq = req.clone({ headers });

  // Bypass para que el logout hacia el backend siempre concluya
  const isLogoutRequest = req.url.includes('/auth/logout');
  if (isLogoutRequest) {
    return next(modifiedReq);
  }

  // Cancela automáticamente peticiones clínicas en vuelo ante loggedOut$
  return next(modifiedReq).pipe(takeUntil(sessionState.loggedOut$));
};
```

### 3.5 Interceptor de Captura de Errores 401 ([`auth-error.interceptor.ts`](file:///Users/usuario/Desktop/nx-boilerplate/libs/shared/data-access/src/lib/interceptors/auth-error.interceptor.ts))

```typescript
export const authErrorInterceptor: HttpInterceptorFn = (req, next) => {
  const sessionState = inject(SessionStateService);
  const router = inject(Router);

  return next(req).pipe(
    catchError((error: unknown) => {
      if (error instanceof HttpErrorResponse && error.status === 401) {
        const isAuthEndpoint =
          req.url.includes('/auth/login') || req.url.includes('/auth/logout');

        if (!isAuthEndpoint && sessionState.isAuthenticated()) {
          try {
            sessionStorage.removeItem('calendar_relink_dismissed');
            sessionStorage.removeItem('oauth_state');
          } catch {
            // Manejo seguro
          }

          sessionState.clearSession();

          if (!router.url.startsWith('/login')) {
            router.navigate(['/login'], { replaceUrl: true });
          }
        }
      }
      return throwError(() => error);
    })
  );
};
```

### 3.6 Guard Funcional de Rutas ([`auth.guard.ts`](file:///Users/usuario/Desktop/nx-boilerplate/libs/shared/data-access/src/lib/guards/auth.guard.ts))

```typescript
export const authGuard: CanActivateFn = () => {
  const sessionState = inject(SessionStateService);
  const router = inject(Router);

  if (sessionState.isAuthenticated()) {
    return true;
  }

  return router.createUrlTree(['/login']);
};
```

### 3.7 Purga en Memoria en Servicios SSOT de Microfrontends (`resetState()`)

Cada servicio de dominio inyecta `SessionStateService` y `DestroyRef`, suscribiéndose a `loggedOut$` para restablecer sus señales a su estado inicial:

| Microfrontend | Servicio SSOT | Señales Purgadas en `resetState()` |
|---|---|---|
| `agendador-citas` | [`AppointmentLogicService`](file:///Users/usuario/Desktop/nx-boilerplate/apps/agendador-citas/src/app/services/appointment-logic.service.ts) | `#bookingContext`, `_patientHistory`, `#weekDays`, `#activeProfessional`, `#availableProfessionals`, `_procedures`, `#currentWeekOffset`, `#calendarError`, `#isNewPatient`, `#activeTab` $\rightarrow$ `FORM`. |
| `agendador-citas` | [`ConfirmacionCitasService`](file:///Users/usuario/Desktop/nx-boilerplate/apps/agendador-citas/src/app/services/confirmacion-citas.service.ts) | `#dailyAppointments`, `#searchQuery`, `#selectedDoctorEmail`, `#selectedStatus`, `#selectedDate`, `#error`, `#isLoadingDashboard`. |
| `historial-pacientes` | [`HistorialPacientesService`](file:///Users/usuario/Desktop/nx-boilerplate/apps/historial-pacientes/src/app/services/historial-pacientes.service.ts) | `#patientsList`, `#selectedPatient`, `#clinicalRecords`, `#doctors`, `#procedures`, `#error`, `#saveError`, `#activeTab` $\rightarrow$ `DIRECTORY`. |
| `lista-profesionales` | [`ProfesionalesAdminService`](file:///Users/usuario/Desktop/nx-boilerplate/apps/lista-profesionales/src/app/services/profesionales-admin.service.ts) | `#profesionalesList`, `#editingProfessional`, `#procedures`, `#categories`, `#error`, `#saveError`, `#activeTab` $\rightarrow$ `LIST`. |
| `procedimientos-medicos` | [`ProcedimientosAdminService`](file:///Users/usuario/Desktop/nx-boilerplate/apps/procedimientos-medicos/src/app/services/procedimientos-admin.service.ts) | `#allProcedimientos`, `#editingProcedure`, `#isRestoringInactive`, `#doctors`, `#error`, `#saveError`, `#activeTab` $\rightarrow$ `LIST`. |

---

## 4. Arquitectura de Revocación y Seguridad en Backend

### 4.1 Servicio de Lista Negra en Redis ([`token-blacklist.service.ts`](file:///Users/usuario/Desktop/nx-boilerplate/services/api-gateway/src/services/token-blacklist.service.ts))
* Calcula el hash SHA-256 (`crypto.createHash('sha256')`) del JWT.
* Almacena en Redis con llave `auth:blacklist:<hash>` y expiración exacta (`EX ttlSeconds`).

### 4.2 Endpoint `POST /api/auth/logout` ([`auth.controller.ts`](file:///Users/usuario/Desktop/nx-boilerplate/services/api-gateway/src/controllers/auth.controller.ts))
* Idempotente (`200 OK`).
* Emite el evento de auditoría `auth.user-logged-out` (`UserLoggedOutEventDto`) hacia `procedures_queue` en RabbitMQ.

### 4.3 `JwtAuthGuard` ([`jwt-auth.guard.ts`](file:///Users/usuario/Desktop/nx-boilerplate/services/api-gateway/src/guards/jwt-auth.guard.ts))
* Verifica firma, expiración y consulta en Redis `isTokenRevoked(token)`.
* Inyecta el usuario verificado en `request.user` para que `@CurrentConsultorio()` resuelva el `consultorioId` de forma criptográficamente segura.

### 4.4 `NoCacheInterceptor` ([`no-cache.interceptor.ts`](file:///Users/usuario/Desktop/nx-boilerplate/services/api-gateway/src/interceptors/no-cache.interceptor.ts))
* Inyecta `Cache-Control: no-store, no-cache, must-revalidate, proxy-revalidate`, `Pragma: no-cache`, `Expires: 0` y `Surrogate-Control: no-store` en todos los controladores clínicos sensibles.

---

## 5. Matriz de Variables de Almacenamiento y Estado en LogOut

| Clave / Recurso | Capa / Ubicación | Ciclo de Vida | Acción en `logout()` | Propósito |
|---|---|---|---|---|
| `nx_clinic_session` | `localStorage` (Navegador) | Persistente | **Eliminado (`removeItem`)** | Contiene el token JWT, usuario y datos del consultorio. |
| `calendar_relink_dismissed` | `sessionStorage` (Navegador) | Por pestaña | **Eliminado (`removeItem`)** | Bandera que silencia el modal de re-vinculación de Google Calendar. |
| `oauth_state` | `sessionStorage` (Navegador) | Transitorio | **Eliminado (`removeItem`)** | Estado CSRF de autenticación con Google. |
| `#session` | Memoria JS (`SessionStateService`) | Duración de app | **Asignado a `null`** | Desencadena la recomputación reactiva (`isAuthenticated() = false`). |
| `auth:blacklist:<sha256>` | Memoria Redis (`api-gateway`) | TTL dinámico (`EX`) | **Creado (`SET ... EX`)** | Invalida el JWT en servidor hasta su expiración natural. |
| Señales SSOT de MFEs | Memoria JS (Servicios MFE) | Duración de app | **Purgadas (`resetState`)** | Evita fugas de datos clínicos y administrativos entre sesiones. |
| `encryptedRefreshToken` | MongoDB Atlas (`auth-users`) | Persistente | **Preservado Intacto** | **Regla innegociable:** Permite que la sincronización delegada de Google Calendar siga operando en segundo plano. |

---

## 6. Cobertura de Pruebas Unitarias

| Suite de Pruebas | Archivo de Especificación | Casos de Prueba Clave |
|---|---|---|
| **App Shell (Host)** | [`app-shell/src/app/app.spec.ts`](file:///Users/usuario/Desktop/nx-boilerplate/app-shell/src/app/app.spec.ts) | Orden estricto de llamada a API antes de limpiar sesión, resiliencia con `finalize()`, reacción a eventos cross-tab. |
| **Session State Service** | [`session-state.service.spec.ts`](file:///Users/usuario/Desktop/nx-boilerplate/libs/shared/data-access/src/lib/services/session-state.service.spec.ts) | Emisión de `loggedOut$`, sincronización cross-tab (`StorageEvent`), opción `removeStorage: false`. |
| **Session Token Interceptor** | [`session-token.interceptor.spec.ts`](file:///Users/usuario/Desktop/nx-boilerplate/libs/shared/data-access/src/lib/interceptors/session-token.interceptor.spec.ts) | Cancelación en vuelo con `takeUntil(loggedOut$)` y bypass para `/auth/logout`. |
| **Auth Error Interceptor** | [`auth-error.interceptor.spec.ts`](file:///Users/usuario/Desktop/nx-boilerplate/libs/shared/data-access/src/lib/interceptors/auth-error.interceptor.spec.ts) | Captura centralizada de 401, purga de estado y redirección a `/login`. Exclusión de endpoints auth. |
| **AuthGuard (Frontend)** | [`auth.guard.spec.ts`](file:///Users/usuario/Desktop/nx-boilerplate/libs/shared/data-access/src/lib/guards/auth.guard.spec.ts) | Retorno de `true` con sesión y de `UrlTree` hacia `/login` sin sesión. |
| **AppointmentLogicService** | [`appointment-logic.service.spec.ts`](file:///Users/usuario/Desktop/nx-boilerplate/apps/agendador-citas/src/app/services/appointment-logic.service.spec.ts) | Purga de `bookingContext`, expediente de paciente, días de calendario y reseteo de pestaña a `FORM`. |
| **ConfirmacionCitasService** | [`confirmacion-citas.service.spec.ts`](file:///Users/usuario/Desktop/nx-boilerplate/apps/agendador-citas/src/app/services/confirmacion-citas.service.spec.ts) | Purga de citas diarias, filtros de búsqueda y restablecimiento de estado. |
| **HistorialPacientesService** | [`historial-pacientes.service.spec.ts`](file:///Users/usuario/Desktop/nx-boilerplate/apps/historial-pacientes/src/app/services/historial-pacientes.service.spec.ts) | Purga de pacientes, paciente seleccionado, registros clínicos y reseteo a `DIRECTORY`. |
| **ProfesionalesAdminService** | [`profesionales-admin.service.spec.ts`](file:///Users/usuario/Desktop/nx-boilerplate/apps/lista-profesionales/src/app/services/profesionales-admin.service.spec.ts) | Purga de profesionales, profesional en edición y reseteo a `LIST`. |
| **ProcedimientosAdminService** | [`procedimientos-admin.service.spec.ts`](file:///Users/usuario/Desktop/nx-boilerplate/apps/procedimientos-medicos/src/app/services/procedimientos-admin.service.spec.ts) | Purga de catálogo de procedimientos, procedimiento en edición y reseteo a `LIST`. |
| **JwtAuthGuard (Backend)** | [`jwt-auth.guard.spec.ts`](file:///Users/usuario/Desktop/nx-boilerplate/services/api-gateway/src/guards/jwt-auth.guard.spec.ts) | Token ausente (401), formato inválido (401), expirado (401), token en blacklist (401) y token válido (200). |
| **TokenBlacklistService** | [`token-blacklist.service.spec.ts`](file:///Users/usuario/Desktop/nx-boilerplate/services/api-gateway/src/services/token-blacklist.service.spec.ts) | Hash SHA-256, TTL dinámico y tolerancia a desconexión de Redis. |
| **NoCacheInterceptor** | [`no-cache.interceptor.spec.ts`](file:///Users/usuario/Desktop/nx-boilerplate/services/api-gateway/src/interceptors/no-cache.interceptor.spec.ts) | Inyección obligatoria de las 4 cabeceras HTTP anti-caché. |

---

## 7. Hoja de Ruta para Robustecimiento Futuro

1. **Sincronización Cross-Tab y Cancelación en Vuelo:** **Completado.** Implementado en `SessionStateService` (`storage` event) y `sessionTokenInterceptor` (`takeUntil(loggedOut$)`).
2. **Canonicidad de `AuthGuard` y Captura Centralizada 401:** **Completado.** Implementado en `authGuard` y `authErrorInterceptor`, activado en `app-shell`.
3. **Purga SSOT en Memoria de Microfrontends:** **Completado.** Implementado en los 5 servicios de dominio mediante `resetState()`.
4. **Migración a Cookies `HttpOnly; Secure; SameSite=Strict`:** Evaluar la emisión de tokens mediante cookies seguras desde el Gateway para reducir la superficie de exposición ante ataques XSS en `localStorage`.
5. **Rotación Automática de Refresh Tokens en Cliente:** Implementar un mecanismo proactivo de renovación de token antes de la expiración para evitar desconexiones en sesiones prolongadas.
