# Sistema de Cierre de Sesión (LogOut)

> **Ficha Técnica del Módulo**  
> * **Ubicación en Monorepo:** Transversal — `app-shell/src/app/`, `libs/shared/data-access/src/lib/services/`, `apps/login/`  
> * **Tipo de Módulo:** Feature Arquitectónica Transversal (Frontend Host + Data Access + Backend Stateless JWT)  
> * **Tags Nx (`project.json`):** `["scope:shared", "type:data-access"]`, `["scope:frontend", "type:app"]`  
> * **Estado:** Activo / Funcional en Cliente (Client-Side Stateless Logout)  
> * **Documentos Relacionados:** [`04-auth-sesion-multi-tenant.md`](./documentacion-back/04-auth-sesion-multi-tenant.md), [`app-shell.md`](./documentacion-front/app-shell.md), [`login.md`](./documentacion-front/login.md)

---

## 1. Propósito y Resumen Ejecutivo

El **Sistema de Cierre de Sesión (LogOut)** permite a los profesionales de la salud y administradores terminar su sesión de trabajo activa en el ecosistema de Microfrontends (MFE). Su objetivo principal es:

1. **Destruir el estado reactivo en memoria:** Restablecer a `null` todas las señales de identidad (`currentUser`, `consultorioId`, `accessToken`, etc.) compartidas por el monorepo.
2. **Purgar la persistencia local:** Eliminar del almacenamiento del navegador (`localStorage` y `sessionStorage`) los tokens de acceso y banderas transitorias de sesión.
3. **Bloquear la propagación de credenciales:** Evitar que peticiones HTTP subsiguientes incluyan cabeceras de autorización (`Authorization: Bearer <token>`) o identificación multi-tenant (`X-Consultorio-Id`).
4. **Reconducir la experiencia de usuario:** Desmontar las vistas operativas y redirigir al Host hacia la pantalla de autenticación federada (`/login`).
5. **Revocación activa y auditoría en servidor:** Invalidar el token JWT en una lista negra en Redis (`auth:blacklist:<sha256>`) con TTL dinámico e informar asíncronamente el cierre a `procedures_queue` por RabbitMQ (`auth.user-logged-out`).

Actualmente, el sistema combina una purga reactiva inmediata en el cliente con invalidación centralizada en Redis y registro de auditoría en backend.

---

## 2. Diagrama de Arquitectura y Cascada de Reactividad

### 2.1 Flujo Secuencial de Cierre de Sesión

```mermaid
sequenceDiagram
    autonumber
    actor Usuario as Médico / Administrador
    participant HostUI as App Shell Toolbar (:4200)
    participant ShellComp as App Component (app.ts)
    participant SessionSvc as SessionStateService (data-access)
    participant Storage as Browser Storage (localStorage / sessionStorage)
    participant Interceptor as sessionTokenInterceptor
    participant Router as Angular Router
    participant LoginMFE as MFE Login (:4202/login)

    Usuario->>HostUI: Clic en botón "Cerrar sesión" (icono logout)
    HostUI->>ShellComp: Dispara evento logout()
    
    rect rgb(240, 248, 255)
        note over ShellComp,Storage: 1. Limpieza de Almacenamiento Local
        ShellComp->>Storage: sessionStorage.removeItem('calendar_relink_dismissed')
        ShellComp->>SessionSvc: clearSession()
        SessionSvc->>Storage: localStorage.removeItem('nx_clinic_session')
        SessionSvc->>SessionSvc: this.#session.set(null)
    end

    rect rgb(255, 245, 238)
        note over SessionSvc,HostUI: 2. Cascada Reactiva de Signals
        SessionSvc-->>ShellComp: isAuthenticated() -> false
        SessionSvc-->>ShellComp: currentUser() -> null
        SessionSvc-->>ShellComp: currentWorkspace() -> null
        SessionSvc-->>HostUI: Toolbar conmutada a botón "Iniciar Sesión"
        SessionSvc-->>HostUI: Sidenav restablece marca por defecto ('Dras Botero')
    end

    rect rgb(245, 255, 245)
        note over Interceptor: 3. Interceptación HTTP Desactivada
        SessionSvc-->>Interceptor: accessToken() === null (No inyecta Authorization)
        SessionSvc-->>Interceptor: consultorioId() === null (No inyecta X-Consultorio-Id)
    end

    ShellComp->>Router: navigate(['/login'])
    Router->>LoginMFE: Carga remota de MFE Login
    LoginMFE-->>Usuario: Muestra GoogleLoginCardComponent
```

---

## 3. Detalle de Implementación por Capas

### 3.1 Disparador en Capa de Presentación ([`app-shell/src/app/app.html`](file:///Users/usuario/Desktop/nx-boilerplate/app-shell/src/app/app.html))

El botón de cierre de sesión se ubica en el cuadrante superior derecho de la barra de navegación principal (`MatToolbar`), condicionado por la señal `isAuthenticated()`:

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
  <button mat-icon-button (click)="logout()" title="Cerrar sesión" aria-label="Cerrar sesión">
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

El método `logout()` ejecuta la orquestación:

```typescript
logout(): void {
  // 1. Elimina la bandera de supresión del modal de calendario desvinculado
  sessionStorage.removeItem(RELINK_DISMISSED_KEY); // 'calendar_relink_dismissed'

  // 2. Limpia el almacén central de sesión
  this.sessionState.clearSession();

  // 3. Redirige al punto de autenticación federada
  this.router.navigate(['/login']);
}
```

### 3.3 Servicio de Estado de Sesión ([`session-state.service.ts`](file:///Users/usuario/Desktop/nx-boilerplate/libs/shared/data-access/src/lib/services/session-state.service.ts))

Ubicado en `@nx-boilerplate/data-access` como servicio singleton (`providedIn: 'root'`), gestiona la fuente de verdad mediante una señal privada `#session`:

```typescript
export const SESSION_STORAGE_KEY = 'nx_clinic_session';

@Injectable({ providedIn: 'root' })
export class SessionStateService {
  readonly #session = signal<IAuthSessionResponse | null>(this.readSessionFromStorage());

  readonly session = this.#session.asReadonly();
  readonly currentUser = computed<IAuthUser | null>(() => this.#session()?.user ?? null);
  readonly currentWorkspace = computed<IAuthWorkspace | null>(() => this.#session()?.workspace ?? null);
  readonly consultorioId = computed<string | null>(() => this.#session()?.workspace.consultorioId ?? null);
  readonly nombreConsultorio = computed<string | null>(() => this.#session()?.workspace.nombre_consultorio ?? null);
  readonly accessToken = computed<string | null>(() => this.#session()?.accessToken ?? null);
  readonly isAuthenticated = computed<boolean>(() => !!this.#session()?.accessToken);
  readonly userRole = computed<UserRole | null>(() => this.#session()?.user.rol ?? null);
  readonly isSuperAdmin = computed<boolean>(() => this.userRole() === 'Super_Admin');

  clearSession(): void {
    try {
      localStorage.removeItem(SESSION_STORAGE_KEY);
    } catch {
      // Manejo seguro ante entornos con almacenamiento restringido
    }
    this.#session.set(null);
  }
}
```

### 3.4 Impacto en la Capa de Transporte HTTP ([`session-token.interceptor.ts`](file:///Users/usuario/Desktop/nx-boilerplate/libs/shared/data-access/src/lib/interceptors/session-token.interceptor.ts))

Una vez ejecutado `clearSession()`, `accessToken()` y `consultorioId()` devuelven `null`. Por tanto, el interceptor funcional deja de modificar las cabeceras HTTP salientes:

```typescript
export const sessionTokenInterceptor: HttpInterceptorFn = (req, next) => {
  const sessionState = inject(SessionStateService);
  const token = sessionState.accessToken();
  const consultorioId = sessionState.consultorioId();

  let headers = req.headers;

  // Al hacer logout, token === null -> No se adjunta Bearer
  if (token && !headers.has('Authorization')) {
    headers = headers.set('Authorization', `Bearer ${token}`);
  }

  // Al hacer logout, consultorioId === null -> No se adjunta X-Consultorio-Id
  if (consultorioId && !headers.has('X-Consultorio-Id')) {
    headers = headers.set('X-Consultorio-Id', consultorioId);
  }

  const modifiedReq = req.clone({ headers });
  return next(modifiedReq);
};
```

---

## 4. Matriz de Variables de Almacenamiento y Estado en LogOut

| Clave de Almacenamiento | Ubicación | Ciclo de Vida | Acción en `logout()` | Propósito |
|---|---|---|---|---|
| `nx_clinic_session` | `localStorage` | Persistente (sobrevive reinicios del navegador) | **Eliminado (`removeItem`)** | Contiene el token JWT, perfil de usuario `IAuthUser` y datos de consultorio `IAuthWorkspace`. |
| `calendar_relink_dismissed` | `sessionStorage` | Por pestaña activa | **Eliminado (`removeItem`)** | Bandera `'1'` que indica si el usuario pospuso el modal de re-vinculación de Google Calendar en la sesión actual. |
| `oauth_state` | `sessionStorage` | Transitorio (un solo uso) | *No afectado directamente* (se purga automáticamente al completar cualquier intercambio OAuth) | Objeto JSON `{ nonce, purpose, returnUrl }` para mitigación de ataques CSRF en OAuth 2.0. |
| `#session` (Signal) | Memoria JS | Duración de la aplicación en ejecución | **Asignado a `null`** | Desencadena la recomputación de todas las señales derivadas (`isAuthenticated`, `currentUser`, etc.). |

---

## 5. Comportamiento en Backend (Revocación en Redis y Auditoría RabbitMQ)

### 5.1 Endpoint `POST /api/auth/logout` en API Gateway
El API Gateway expone el endpoint `POST /api/auth/logout` (`200 OK` idempotente):
* **Extracción de Credenciales:** Lee el header `Authorization: Bearer <token>`. Si no viene o no es válido, responde `200 OK` sin fallar.
* **Cálculo de TTL Dinámico:** Verifica el token con `JwtService`, extrae `exp` y calcula el TTL restante en segundos (`payload.exp - Math.floor(Date.now() / 1000)`).
* **Lista Negra en Redis (`TokenBlacklistService`):**
  * Para no almacenar el JWT crudo en memoria, calcula su hash SHA-256 (`crypto.createHash('sha256')`).
  * Almacena la llave `auth:blacklist:<hash>` con valor `'1'` y expiración exacta (`EX ttlSeconds`).
  * Si `ttlSeconds <= 0`, el token ya expiró y no realiza escritura.
* **Evento Asíncrono de Auditoría (`procedures_queue`):**
  * Emite el evento `auth.user-logged-out` (`UserLoggedOutEventDto`) hacia `PROCEDURES_SERVICE` con `{ email, consultorioId, loggedOutAt }`.
  * `AuthMessageController` en `services/procedures-service` recibe el evento con `ValidationPipe` estricto y genera el log estructurado de auditoría.

### 5.2 Validez Criptográfica y Mitigación con Blacklist
* Los tokens JWT emitidos conservan su firma `HS256`, pero cualquier verificación contra `TokenBlacklistService.isTokenRevoked(token)` detectará el hash revocado mientras dure su TTL original.

### 5.3 Relación con Google OAuth y Google Calendar
* **Google Workspace / Cuenta de Google:** Cerrar sesión en la aplicación médica **no** cierra la sesión de Google del usuario en el navegador (`accounts.google.com`).
* **Preservación del Refresh Token Delegado:** **Regla estricta:** el logout **nunca elimina** el `encryptedRefreshToken` de la colección `auth-users`. La sincronización de citas y el calendario delegado de los profesionales continúan operando normalmente en segundo plano.

---

## 6. Limitaciones Actuales y Brechas Arquitectónicas

> [!WARNING]
> Las siguientes áreas representan el estado de evolución actual del sistema y deben tenerse en cuenta para auditorías de seguridad y robustecimiento:

1. **Revocación Centralizada en Servidor (Implementado):**
   * Endpoint `POST /api/auth/logout` en `services/api-gateway` conectado a Redis mediante `TokenBlacklistService`.
   * El token JWT revocado se almacena hasheado (SHA-256) con su TTL remanente (`auth:blacklist:<hash>`).
   * [`JwtAuthGuard`](file:///Users/usuario/Desktop/nx-boilerplate/services/api-gateway/src/guards/jwt-auth.guard.ts) intercepta peticiones a controladores clínicos (`PatientsController`, `ClinicalRecordsController`, `AppointmentsController`, `AppointmentConfirmationController`) y rechaza con `401 Unauthorized` si el token fue revocado o expiró.
   * Notificación asíncrona de auditoría vía RabbitMQ hacia `procedures_queue` con patrón `auth.user-logged-out` (`UserLoggedOutEventDto`).
2. **Sincronización Multi-Pestaña no Automatizada:**
   * Si el usuario tiene la aplicación abierta en la Pestaña A y en la Pestaña B, y presiona "Cerrar sesión" en la Pestaña A:
     * `localStorage.removeItem('nx_clinic_session')` se ejecuta.
     * Sin embargo, la Pestaña B mantendrá en memoria su señal `#session` activa hasta que recargue la página o intente una acción, debido a que `SessionStateService` no tiene implementado un listener de eventos `'storage'`:
       ```typescript
       window.addEventListener('storage', (event) => {
         if (event.key === SESSION_STORAGE_KEY && !event.newValue) {
           this.#session.set(null);
         }
       });
       ```
3. **Ausencia de `AuthGuard` Funcional en Rutas:**
   * El `AuthGuard` que previene el acceso directo por URL a los microfrontends (`/dashboard`, `/agendador-citas`, etc.) fue diferido a una fase posterior.
   * Si un usuario deslogueado introduce manualmente la ruta `/dashboard`, el Host renderizará el contenedor del remote. No obstante, las llamadas a la API fallarán o asumirán el valor de fallback multi-tenant (`'consultorio-default'`).
4. **Almacenamiento en `localStorage` (XSS Surface):**
   * Guardar el JWT en `localStorage` expone el token a ataques Cross-Site Scripting (XSS). La alternativa más robusta a futuro son cookies `HttpOnly; Secure; SameSite=Strict`.

---

## 7. Pruebas Unitarias de Verificación

El comportamiento de LogOut se encuentra verificado mediante pruebas unitarias en Vitest en dos suites clave:

### A. Host (`app-shell/src/app/app.spec.ts`)
```typescript
it('debe reflejar el estado de autenticación y cerrar sesión con logout()', () => {
  const navigateSpy = vi.spyOn(router, 'navigate');

  // 1. Simular sesión activa
  sessionState.setSession(mockSession);
  expect(component.isAuthenticated()).toBe(true);

  // 2. Ejecutar logout
  component.logout();

  // 3. Aserciones de verificación
  expect(component.isAuthenticated()).toBe(false);
  expect(sessionState.currentUser()).toBeNull();
  expect(navigateSpy).toHaveBeenCalledWith(['/login']);
});
```

### B. Servicio de Datos (`libs/shared/data-access/src/lib/services/session-state.service.spec.ts`)
```typescript
it('debe limpiar las señales y remover la clave de localStorage al invocar clearSession', () => {
  const service = TestBed.inject(SessionStateService);

  service.setSession(mockSession);
  expect(service.isAuthenticated()).toBe(true);

  service.clearSession();

  expect(service.session()).toBeNull();
  expect(service.currentUser()).toBeNull();
  expect(service.consultorioId()).toBeNull();
  expect(service.isAuthenticated()).toBe(false);
  expect(localStorage.getItem(SESSION_STORAGE_KEY)).toBeNull();
});
```

Para ejecutar estas suites:
```bash
# Probar el Host
npx vitest run --root app-shell

# Probar la capa de datos compartida
npx vitest run --root libs/shared/data-access
```

---

## 8. Hoja de Ruta para Robustecimiento (Roadmap Recomendado)

Para elevar el sistema de LogOut a un estándar bancario/clínico de nivel corporativo, se recomienda programar las siguientes mejoras en fases futuras:

1. **Sincronización Cross-Tab:** Incorporar en `SessionStateService` la escucha activa del evento `storage` de la Web API para que el cierre de sesión en una pestaña propague de inmediato el estado en todas las pestañas abiertas.
2. **Endpoint `POST /api/auth/logout` con Blacklist de Tokens:** Crear un endpoint en el `api-gateway` que almacene en una caché de Redis (con TTL idéntico al tiempo restante del JWT) los tokens invalidados, consultados por un interceptor o guard global.
3. **Implementación de `AuthGuard` Canónico:** Asignar un `canActivate` a nivel de rutas en `app-shell/src/app/app.routes.ts` que redirija a `/login` si `SessionStateService.isAuthenticated()` es `false`.
4. **Migración a Cookies `HttpOnly`:** Reemplazar el almacenamiento de `accessToken` en `localStorage` por cookies seguras emitidas directamente por el Gateway, eliminando la exposición de credenciales ante scripts maliciosos.
