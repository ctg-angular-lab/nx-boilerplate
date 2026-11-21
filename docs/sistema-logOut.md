# Sistema de Cierre de Sesión (LogOut)

> **Ficha Técnica del Módulo**  
> * **Ubicación en Monorepo:** Transversal  
>   * **Frontend:** `app-shell/src/app/`, `libs/shared/data-access/src/lib/services/`, `libs/shared/data-access/src/lib/interceptors/`  
>   * **Backend:** `services/api-gateway/src/controllers/auth.controller.ts`, `services/api-gateway/src/guards/jwt-auth.guard.ts`, `services/api-gateway/src/interceptors/no-cache.interceptor.ts`, `services/api-gateway/src/services/token-blacklist.service.ts`  
>   * **Microservicios AMQP:** `services/procedures-service/src/controllers/auth-message.controller.ts`  
>   * **Contratos y DTOs:** `@nx-boilerplate/shared-dtos` (`UserLoggedOutEventDto`), `@nx-boilerplate/api-interfaces`  
> * **Tipo de Módulo:** Feature Arquitectónica Integral (Frontend Reactivo + Revocación Centralizada Redis + Guard de Seguridad + Prevención de Caché + Auditoría RabbitMQ)  
> * **Tags Nx (`project.json`):** `["scope:shared", "type:data-access"]`, `["scope:frontend", "type:app"]`, `["scope:backend", "type:service"]`  
> * **Estado:** **Activo y Robusto (End-to-End)**  
> * **Documentos Relacionados:** [`00-api-gateway.md`](./documentacion-back/00-api-gateway.md), [`04-auth-sesion-multi-tenant.md`](./documentacion-back/04-auth-sesion-multi-tenant.md), [`app-shell.md`](./documentacion-front/app-shell.md), [`login.md`](./documentacion-front/login.md)

---

## 1. Propósito y Resumen Ejecutivo

El **Sistema de Cierre de Sesión (LogOut)** garantiza la terminación segura y exhaustiva de la sesión de trabajo activa de profesionales de la salud y administradores en el ecosistema monorepo Nx. Su arquitectura combina **cinco líneas de defensa**:

1. **Destrucción Inmediata del Estado Reactivo en Cliente:** Restablece a `null` las señales de identidad (`currentUser`, `consultorioId`, `accessToken`, etc.) compartidas en memoria vía `SessionStateService`.
2. **Purga de Persistencia en Navegador:** Remueve de `localStorage` la sesión serializada (`nx_clinic_session`) y de `sessionStorage` banderas transitorias como `calendar_relink_dismissed`.
3. **Desactivación de Inyección de Credenciales HTTP:** El interceptor funcional `sessionTokenInterceptor` cesa inmediatamente la inyección de `Authorization: Bearer <token>` y `X-Consultorio-Id`.
4. **Revocación Centralizada con TTL Dinámico en Redis:** El endpoint `POST /api/auth/logout` almacena el hash SHA-256 del token en una lista negra de Redis (`auth:blacklist:<hash>`) con tiempo de expiración idéntico al TTL remanente del JWT, impidiendo su reutilización en cualquier cliente o herramienta externa.
5. **Protección en Runtime y Control de Caché en Gateway:**
   * [`JwtAuthGuard`](file:///Users/usuario/Desktop/nx-boilerplate/services/api-gateway/src/guards/jwt-auth.guard.ts) verifica la validez criptográfica y la lista negra de Redis en cada petición clínica, rechazando tokens revocados con `401 Unauthorized`.
   * [`NoCacheInterceptor`](file:///Users/usuario/Desktop/nx-boilerplate/services/api-gateway/src/interceptors/no-cache.interceptor.ts) inyecta cabeceras `no-store, no-cache` para evitar que datos clínicos protegidos queden almacenados en el historial o caché del navegador tras cerrar sesión.
6. **Auditoría Asíncrona Desacoplada (RabbitMQ):** El Gateway emite el evento `auth.user-logged-out` hacia `procedures_queue`, donde `procedures-service` valida y registra la trazabilidad del evento sin bloquear la respuesta al usuario.

---

## 2. Diagrama Global de Arquitectura y Secuencia

```mermaid
sequenceDiagram
    autonumber
    actor Usuario as Médico / Administrador
    participant HostUI as App Shell Toolbar (:4200)
    participant ShellComp as App Component (app.ts)
    participant SessionSvc as SessionStateService (data-access)
    participant Storage as Browser Storage (localStorage / sessionStorage)
    participant GatewayAuth as AuthController (api-gateway :3000)
    participant Redis as Redis Cache (auth:blacklist)
    participant RMQ as RabbitMQ (procedures_queue)
    participant ProcSvc as procedures-service (:auth.user-logged-out)
    participant JwtGuard as JwtAuthGuard (api-gateway)
    participant ClinicalCtrl as Controladores Clínicos (/api/patients, /api/appointments)

    Usuario->>HostUI: Clic en botón "Cerrar sesión" (icono logout)
    HostUI->>ShellComp: Dispara evento logout()
    
    rect rgb(240, 248, 255)
        note over ShellComp,Storage: 1. Purga de Estado Local (Cliente)
        ShellComp->>Storage: sessionStorage.removeItem('calendar_relink_dismissed')
        ShellComp->>SessionSvc: clearSession()
        SessionSvc->>Storage: localStorage.removeItem('nx_clinic_session')
        SessionSvc->>SessionSvc: this.#session.set(null)
    end

    rect rgb(255, 245, 238)
        note over ShellComp,GatewayAuth: 2. Revocación en Servidor y Auditoría
        ShellComp->>GatewayAuth: POST /api/auth/logout (Authorization: Bearer <token>)
        GatewayAuth->>GatewayAuth: Verifica firma y calcula TTL restante
        GatewayAuth->>Redis: SET auth:blacklist:<sha256> 1 EX ttlSeconds
        GatewayAuth->>RMQ: client.emit('auth.user-logged-out', UserLoggedOutEventDto)
        RMQ-->>ProcSvc: @EventPattern('auth.user-logged-out')
        ProcSvc->>ProcSvc: Validación DTO y Registro de Auditoría
        GatewayAuth-->>ShellComp: 200 OK ({ success: true, message: 'Sesión finalizada con éxito' })
    end

    rect rgb(255, 235, 235)
        note over JwtGuard,ClinicalCtrl: 3. Bloqueo Inmediato de Peticiones Subsiguientes
        Usuario->>ClinicalCtrl: Intento de GET /api/patients con token revocado
        ClinicalCtrl->>JwtGuard: canActivate(context)
        JwtGuard->>Redis: isTokenRevoked(sha256) -> true
        JwtGuard-->>Usuario: 401 Unauthorized ('La sesión ha sido cerrada')
    end

    ShellComp->>ShellComp: router.navigate(['/login'])
```

---

## 3. Detalle de Implementación por Capas

### 3.1 Disparador en Capa de Presentación ([`app-shell/src/app/app.html`](file:///Users/usuario/Desktop/nx-boilerplate/app-shell/src/app/app.html))

El botón de cierre de sesión reside en la barra de navegación principal (`MatToolbar`), condicionado reactivamente por la señal `isAuthenticated()`:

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

Orquesta la limpieza en cliente y la redirección:

```typescript
logout(): void {
  // 1. Elimina la bandera de posposición del modal de Google Calendar
  sessionStorage.removeItem(RELINK_DISMISSED_KEY); // 'calendar_relink_dismissed'

  // 2. Limpia el almacén central de sesión (Signals + LocalStorage)
  this.sessionState.clearSession();

  // 3. Redirige a la vista de autenticación
  this.router.navigate(['/login']);
}
```

### 3.3 Servicio de Estado de Sesión ([`session-state.service.ts`](file:///Users/usuario/Desktop/nx-boilerplate/libs/shared/data-access/src/lib/services/session-state.service.ts))

Servicio singleton (`providedIn: 'root'`) que gestiona la fuente de verdad reactiva:

```typescript
export const SESSION_STORAGE_KEY = 'nx_clinic_session';

@Injectable({ providedIn: 'root' })
export class SessionStateService {
  readonly #session = signal<IAuthSessionResponse | null>(this.readSessionFromStorage());

  readonly session = this.#session.asReadonly();
  readonly currentUser = computed<IAuthUser | null>(() => this.#session()?.user ?? null);
  readonly currentWorkspace = computed<IAuthWorkspace | null>(() => this.#session()?.workspace ?? null);
  readonly consultorioId = computed<string | null>(() => this.#session()?.workspace.consultorioId ?? null);
  readonly accessToken = computed<string | null>(() => this.#session()?.accessToken ?? null);
  readonly isAuthenticated = computed<boolean>(() => !!this.#session()?.accessToken);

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

### 3.4 Desactivación y Cancelación en Vuelo en el Interceptor HTTP ([`session-token.interceptor.ts`](file:///Users/usuario/Desktop/nx-boilerplate/libs/shared/data-access/src/lib/interceptors/session-token.interceptor.ts))

Al restablecer `#session` a `null`, `accessToken()` y `consultorioId()` devuelven `null`. Además, el interceptor cancela automáticamente todas las peticiones en vuelo mediante `takeUntil(sessionState.loggedOut$)`, exceptuando la llamada a `/auth/logout`:

```typescript
export const sessionTokenInterceptor: HttpInterceptorFn = (req, next) => {
  const sessionState = inject(SessionStateService);
  const token = sessionState.accessToken();
  const consultorioId = sessionState.consultorioId();

  let headers = req.headers;

  // Si no hay token activo, no adjunta Authorization
  if (token && !headers.has('Authorization')) {
    headers = headers.set('Authorization', `Bearer ${token}`);
  }

  // Si no hay consultorio activo, no adjunta X-Consultorio-Id
  if (consultorioId && !headers.has('X-Consultorio-Id')) {
    headers = headers.set('X-Consultorio-Id', consultorioId);
  }

  const modifiedReq = req.clone({ headers });

  // Permite que la petición de logout al backend complete su ciclo
  const isLogoutRequest = req.url.includes('/auth/logout');
  if (isLogoutRequest) {
    return next(modifiedReq);
  }

  // Cancela automáticamente peticiones clínicas en vuelo al cerrar sesión
  return next(modifiedReq).pipe(takeUntil(sessionState.loggedOut$));
};
```

---

## 4. Arquitectura de Revocación y Seguridad en Backend

### 4.1 Servicio de Lista Negra en Redis ([`token-blacklist.service.ts`](file:///Users/usuario/Desktop/nx-boilerplate/services/api-gateway/src/services/token-blacklist.service.ts))

Ubicado en `services/api-gateway`, gestiona la persistencia volátil de tokens invalidados con ioredis:

```typescript
@Injectable()
export class TokenBlacklistService {
  private readonly redisClient: Redis;

  // Calcula SHA-256 para no almacenar JWTs crudos en memoria
  private hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  // Almacena en Redis con TTL dinámico en segundos
  async revokeToken(token: string, ttlSeconds: number): Promise<void> {
    if (!token || ttlSeconds <= 0) return;
    const key = `auth:blacklist:${this.hashToken(token)}`;
    await this.redisClient.set(key, '1', 'EX', ttlSeconds);
  }

  // Verifica si el hash del token existe en la lista de bloqueo
  async isTokenRevoked(token: string): Promise<boolean> {
    if (!token) return false;
    const key = `auth:blacklist:${this.hashToken(token)}`;
    const exists = await this.redisClient.exists(key);
    return exists === 1;
  }
}
```

### 4.2 Endpoint `POST /api/auth/logout` ([`auth.controller.ts`](file:///Users/usuario/Desktop/nx-boilerplate/services/api-gateway/src/controllers/auth.controller.ts))

* **Idempotencia:** Si la petición no incluye token o el token no es válido, responde `200 OK` para asegurar que el cliente siempre pueda completar su flujo.
* **Cálculo de TTL:** Extrae `payload.exp` y descuenta la marca de tiempo actual (`Math.floor(Date.now() / 1000)`).
* **Emisión Asíncrona (RabbitMQ):** Emite el evento `auth.user-logged-out` con el contrato [`UserLoggedOutEventDto`](file:///Users/usuario/Desktop/nx-boilerplate/libs/shared/dtos/src/lib/auth.dto.ts):
  ```typescript
  export class UserLoggedOutEventDto {
    @IsEmail() @IsNotEmpty() email!: string;
    @IsString() @IsNotEmpty() consultorioId!: string;
    @IsISO8601() @IsNotEmpty() loggedOutAt!: string;
  }
  ```

### 4.3 `JwtAuthGuard` ([`jwt-auth.guard.ts`](file:///Users/usuario/Desktop/nx-boilerplate/services/api-gateway/src/guards/jwt-auth.guard.ts))

Guard aplicado a todos los controladores clínicos sensibles para validar la sesión y consultar la lista negra en Redis:

```typescript
@Injectable()
export class JwtAuthGuard implements CanActivate {
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const token = this.extractTokenFromHeader(request);

    if (!token) {
      throw new UnauthorizedException('Token de sesión requerido');
    }

    const payload = this.jwtService.verify(token); // Lanza UnauthorizedException si expiró o es inválido

    const isRevoked = await this.tokenBlacklistService.isTokenRevoked(token);
    if (isRevoked) {
      throw new UnauthorizedException('La sesión ha sido cerrada');
    }

    // Inyecta el usuario verificado para que @CurrentConsultorio() use el consultorioId real
    request.user = payload;
    return true;
  }
}
```

### 4.4 `NoCacheInterceptor` ([`no-cache.interceptor.ts`](file:///Users/usuario/Desktop/nx-boilerplate/services/api-gateway/src/interceptors/no-cache.interceptor.ts))

Previene que el navegador o proxies almacenen datos clínicos en caché una vez cerrada la sesión:

```typescript
@Injectable()
export class NoCacheInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const response = context.switchToHttp().getResponse<Response>();
    if (response && typeof response.setHeader === 'function') {
      response.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      response.setHeader('Pragma', 'no-cache');
      response.setHeader('Expires', '0');
      response.setHeader('Surrogate-Control', 'no-store');
    }
    return next.handle();
  }
}
```

---

## 5. Matriz de Variables de Almacenamiento y Estado en LogOut

| Clave / Recurso | Capa / Ubicación | Ciclo de Vida | Acción en `logout()` | Propósito |
|---|---|---|---|---|
| `nx_clinic_session` | `localStorage` (Navegador) | Persistente | **Eliminado (`removeItem`)** | Contiene el token JWT, usuario y datos del consultorio. |
| `calendar_relink_dismissed` | `sessionStorage` (Navegador) | Por pestaña | **Eliminado (`removeItem`)** | Bandera que silencia el modal de re-vinculación de Google Calendar. |
| `#session` | Memoria JS (`SessionStateService`) | Duración de app | **Asignado a `null`** | Desencadena la recomputación reactiva (`isAuthenticated() = false`). |
| `auth:blacklist:<sha256>` | Memoria Redis (`api-gateway`) | TTL dinámico (`EX`) | **Creado (`SET ... EX`)** | Invalida el JWT en servidor hasta su expiración natural. |
| `encryptedRefreshToken` | MongoDB Atlas (`auth-users`) | Persistente | **Preservado Intacto** | **Regla innegociable:** Permite que la sincronización delegada de Google Calendar siga operando en segundo plano. |

---

## 6. Cobertura de Pruebas Unitarias

El sistema de LogOut cuenta con pruebas automatizadas en Vitest en todas sus capas:

| Suite de Pruebas | Archivo de Especificación | Casos de Prueba Clave |
|---|---|---|
| **App Shell (Host)** | [`app-shell/src/app/app.spec.ts`](file:///Users/usuario/Desktop/nx-boilerplate/app-shell/src/app/app.spec.ts) | Limpieza de sesión, conmutación de botones en toolbar y redirección a `/login`. |
| **Session State Service** | [`session-state.service.spec.ts`](file:///Users/usuario/Desktop/nx-boilerplate/libs/shared/data-access/src/lib/services/session-state.service.spec.ts) | Remoción de `nx_clinic_session` y reactividad de señales a `null`. |
| **JwtAuthGuard** | [`jwt-auth.guard.spec.ts`](file:///Users/usuario/Desktop/nx-boilerplate/services/api-gateway/src/guards/jwt-auth.guard.spec.ts) | Token ausente (401), formato inválido (401), expirado (401), token en blacklist (401) y token válido (200 + `request.user`). |
| **TokenBlacklistService** | [`token-blacklist.service.spec.ts`](file:///Users/usuario/Desktop/nx-boilerplate/services/api-gateway/src/services/token-blacklist.service.spec.ts) | Cálculo de hash SHA-256, almacenamiento con TTL dinámico y tolerancia a desconexión de Redis. |
| **Auth Controller** | [`auth.controller.spec.ts`](file:///Users/usuario/Desktop/nx-boilerplate/services/api-gateway/src/controllers/auth.controller.spec.ts) | Endpoint `POST /api/auth/logout`: extracción de Bearer, cálculo de TTL y emisión AMQP `auth.user-logged-out`. |
| **NoCacheInterceptor** | [`no-cache.interceptor.spec.ts`](file:///Users/usuario/Desktop/nx-boilerplate/services/api-gateway/src/interceptors/no-cache.interceptor.spec.ts) | Inyección obligatoria de las 4 cabeceras HTTP anti-caché. |
| **AuthErrorInterceptor** | [`auth-error.interceptor.spec.ts`](file:///Users/usuario/Desktop/nx-boilerplate/libs/shared/data-access/src/lib/interceptors/auth-error.interceptor.spec.ts) | Captura centralizada de 401, purga de estado y redirección automática a `/login`. |
| **AuthGuard (Frontend)** | [`auth.guard.spec.ts`](file:///Users/usuario/Desktop/nx-boilerplate/libs/shared/data-access/src/lib/guards/auth.guard.spec.ts) | Protección declarativa de rutas en Angular Router mediante `UrlTree` hacia `/login`. |

Comandos de verificación:
```bash
# Ejecutar todas las pruebas del Gateway (37 pruebas pasando)
npx vitest run --root services/api-gateway

# Ejecutar pruebas del Host y capa de datos (36 pruebas pasando)
npx vitest run --root app-shell
npx vitest run --root libs/shared/data-access
```

---

## 7. Hoja de Ruta para Robustecimiento Futuro

1. **Migración a Cookies `HttpOnly; Secure; SameSite=Strict`:** Evaluar la emisión de tokens mediante cookies seguras desde el Gateway para reducir la superficie de exposición ante ataques XSS en `localStorage`.
2. **Rotación Automática de Refresh Tokens en Cliente:** Implementar un mecanismo proactivo de renovación de token antes de la expiración para evitar desconexiones en sesiones prolongadas.
