# 04 — Autenticación, Sesión de Usuarios y Multi-Tenancy por Consultorio

> **Ficha Técnica del Dominio**  
> * **Microservicios Involucrados:** `services/api-gateway` (endpoints HTTP, emisión de JWT, Google OAuth2) y `services/procedures-service` (controlador RabbitMQ de autenticación)  
> * **Librerías de Dominio:** `libs/backend/procedures-domain` (colección `auth-users`, registro transaccional, cifrado de tokens) y `libs/backend/scheduling-domain` (Google Calendar con OAuth delegado)  
> * **Cola RabbitMQ:** `procedures_queue` (`Transport.RMQ`) — patrones `auth.google-exchange` y `auth.complete-registration`  
> * **Colecciones MongoDB Atlas:** `auth-users` (nueva), `profesionalesActivos`, `counters` (secuencia `consultorioId`), más `consultorioId` en `patients`, `appointments`, `procedimientosMedicos` e `historialMedico`  
> * **Nexo Padre:** [Volver a `00-api-gateway.md`](./00-api-gateway.md) | **Frontend Relacionado:** [`login.md`](../documentacion-front/login.md)  
> * **Configuración Externa (Google Cloud):** [`configuracion-google-clooud.md`](../configuracion-google-clooud.md)

---

## 1. Propósito y Responsabilidad de Negocio

Este dominio habilita el **inicio de sesión federado con Google (OAuth 2.0)** y el **aislamiento multi-consultorio** del sistema. Cada profesional que ingresa queda asociado a un consultorio (`consultorioId`) y toda la información operativa (pacientes, citas, procedimientos, historias clínicas y profesionales) se filtra por ese identificador.

1. **Inicio de Sesión con Google (Gmail):** El usuario se autentica con su cuenta de Google. Si ya está registrado y activo, recibe de inmediato una sesión; si es nuevo o fue invitado, recibe un token temporal de onboarding para completar su registro.
2. **Registro de Consultorio y Profesional (Onboarding):** Un usuario nuevo crea su consultorio (`consultorio-XXX`) como `Super_Admin`; un usuario invitado se une al consultorio que lo invitó con el rol que elija (`Medico_Afiliado` o `Recepcionista`).
3. **Invitación de Afiliados:** Al registrar el consultorio, el `Super_Admin` puede (opcionalmente) listar `correo_afiliados`; el backend los pre-crea en `auth-users` con estado `INVITED`.
4. **Calendario Delegado por Médico:** El `refresh_token` de Google se almacena **cifrado** y permite operar sobre el Google Calendar personal de cada médico.
5. **Aislamiento por Consultorio (Multi-Tenancy):** El `consultorioId` viaja en el JWT y en el header `X-Consultorio-Id`, y el Gateway lo inyecta en los mensajes RabbitMQ.

> [!NOTE]
> Quedan **fuera del alcance actual**: el `AuthGuard` de rutas en los MFEs y la rotación periódica silenciosa del `refresh_token` (planificados para una fase posterior). Ver [`planeacion-fases-session-usuario-backend.md`](../planeacion-fases-session-usuario-backend.md).

---

## 2. Diagrama de Arquitectura y Flujo End-to-End

```mermaid
sequenceDiagram
    autonumber
    actor User as Usuario (Médico / Afiliado)
    participant MFE as MFE Login (:4200/login)
    participant GW as API Gateway (:3000)
    participant Google as Google OAuth2 / userinfo
    participant RMQ as RabbitMQ (procedures_queue)
    participant Dom as procedures-domain
    participant DB as MongoDB Atlas

    User->>MFE: Clic en "Ingresar con cuenta de Gmail"
    MFE->>MFE: state = crypto.randomUUID() en sessionStorage (anti-CSRF)
    MFE->>Google: Redirección OAuth2 (scopes, state, access_type=offline, prompt=consent)
    Google-->>MFE: /login?code=...&state=...
    MFE->>MFE: Valida state === sessionStorage.oauth_state
    MFE->>GW: POST /api/auth/google/exchange { code, redirectUri }
    GW->>Google: getToken({ code, redirect_uri }) + userinfo.get()
    Google-->>GW: { email, given_name, family_name, picture, refresh_token? }
    GW->>RMQ: send('auth.google-exchange', perfil + refreshToken)
    RMQ->>Dom: googleExchange(payload)
    Dom->>DB: findUserByEmail(email)

    alt status === 'ACTIVE'
        Dom->>DB: Si llegó refresh_token: cifra y actualiza (si no, preserva el existente)
        Dom-->>GW: { isRegistered: true, user, workspace(hasAffiliates) }
        GW-->>MFE: 200 { isRegistered: true, session: { accessToken (24h), user, workspace } }
    else Nuevo o status === 'INVITED'
        Dom-->>GW: { isRegistered: false, prefill, invitation }
        GW-->>MFE: 200 { isRegistered: false, onboardingToken (15 min), prefill, invitation }
        User->>MFE: Completa formulario de onboarding
        MFE->>GW: POST /api/auth/register { onboardingToken, ...formData }
        GW->>RMQ: send('auth.complete-registration', { dto, googleProfile })
        RMQ->>Dom: completeRegistration(payload)
        Dom->>DB: 1. Valida anti-colisión de correo_afiliados (409 si hay conflicto)
        Dom->>DB: 2. session.withTransaction(): consultorioId + auth-users ACTIVE + profesionalesActivos + afiliados INVITED
        Dom-->>GW: { user, workspace }
        GW-->>MFE: 201 { accessToken (24h), user, workspace }
    end
```

---

## 3. Modelo de Persistencia

### 3.1 Colección `auth-users` ([`auth-user.schema.ts`](file:///Users/usuario/Desktop/nx-boilerplate/libs/backend/procedures-domain/src/lib/schemas/auth-user.schema.ts))
* `email`: Identificador único global (`unique`, `lowercase`, `trim`, `index`).
* `cedula`, `nombre_completo`, `nombres`, `apellidos`, `celular`, `avatarUrl`.
* `consultorioId` (`index`) y `nombre_consultorio`: Consultorio al que pertenece el usuario.
* `rol`: `'Super_Admin' | 'Medico_Afiliado' | 'Recepcionista'` (`default: 'Super_Admin'`).
* `customPermissions`: `string[]` (reservado para permisos finos).
* `isCalendarLinked`: Indica que el médico delegó su Google Calendar.
* `encryptedRefreshToken` (`select: false`): Refresh token de Google cifrado con AES-256-GCM. **No se devuelve en las proyecciones por defecto.**
* `status`: `'INVITED' | 'ACTIVE' | 'INACTIVE'` (`default: 'ACTIVE'`).

### 3.2 Secuencia `consultorioId` (colección `counters`)
* `ProceduresRepository.getNextConsultorioId(session?)` incrementa atómicamente el documento `_id: 'consultorioId'` (`$inc: { sequence_value: 1 }`, `upsert: true`) y formatea `consultorio-001`, `consultorio-002`, etc.

### 3.3 Campo `consultorioId` y Índices Compuestos en las Colecciones Operativas
Todas las colecciones operativas incorporan `consultorioId` (`required`, `index`, `default: 'consultorio-default'` para compatibilidad con datos previos) y reemplazan los índices únicos globales por índices compuestos por consultorio:

| Colección | Schema | Índices Compuestos |
|---|---|---|
| `procedimientosMedicos` | [`procedure.schema.ts`](file:///Users/usuario/Desktop/nx-boilerplate/libs/backend/procedures-domain/src/lib/schemas/procedure.schema.ts) | `{ consultorioId: 1, idProcedimiento: 1 }` (`unique`) |
| `profesionalesActivos` | [`active-professional.schema.ts`](file:///Users/usuario/Desktop/nx-boilerplate/libs/backend/procedures-domain/src/lib/schemas/active-professional.schema.ts) | `{ consultorioId: 1, cedula: 1 }` (`unique`) |
| `patients` | [`patient.schema.ts`](file:///Users/usuario/Desktop/nx-boilerplate/libs/backend/patients-domain/src/lib/schemas/patient.schema.ts) | `{ consultorioId: 1, cedula: 1 }` (`unique`) |
| `historialMedico` | [`clinical-record.schema.ts`](file:///Users/usuario/Desktop/nx-boilerplate/libs/backend/patients-domain/src/lib/schemas/clinical-record.schema.ts) | `{ consultorioId: 1, cedula_paciente: 1 }` y `{ consultorioId: 1, appointmentId: 1 }` |
| `appointments` | [`appointment.schema.ts`](file:///Users/usuario/Desktop/nx-boilerplate/libs/backend/scheduling-domain/src/lib/schemas/appointment.schema.ts) | `{ consultorioId: 1, appointmentId: 1 }`, `{ consultorioId: 1, startTime: 1 }` y `{ consultorioId: 1, doctorEmail: 1 }` |
| `auth-users` | `auth-user.schema.ts` | Transversal: único global por `email`. |
| `categoriaMedica`, `area_codes` | — | Transversales, sin cambios. |

> [!WARNING]
> Al reemplazar los índices únicos globales por compuestos, los índices previos (`cedula_1`, `idProcedimiento_1`) pueden persistir en MongoDB Atlas hasta ser eliminados manualmente. Si dos consultorios intentan registrar la misma cédula y aparece `E11000 duplicate key`, elimina el índice único global antiguo desde Atlas/Compass.

---

## 4. Casos de Uso y Reglas de Dominio (`ProceduresDomainService`)

Archivo: [`procedures-domain.service.ts`](file:///Users/usuario/Desktop/nx-boilerplate/libs/backend/procedures-domain/src/lib/services/procedures-domain.service.ts)

### 4.1 `googleExchange(payload)`
* **Usuario `ACTIVE`:**
  * **Preservación segura del refresh token:** Solo si Google envía un `refresh_token` nuevo se actualiza `encryptedRefreshToken` (cifrado) e `isCalendarLinked: true`. Si no llega, **se preserva el token cifrado existente** (nunca se sobrescribe con `undefined`).
  * Actualiza `avatarUrl` si cambió y retorna `{ isRegistered: true, user, workspace }`, donde `workspace.hasAffiliates` se calcula con `countUsersByConsultorio(consultorioId) > 1`.
* **Usuario nuevo o `INVITED`:** Retorna `{ isRegistered: false, prefill, invitation, refreshToken }`. `invitation.isInvited` es `true` cuando el correo fue pre-creado por un `Super_Admin`, incluyendo `consultorioId` y `nombre_consultorio` del consultorio anfitrión.

### 4.2 `completeRegistration({ dto, googleProfile })`
1. **Validación Anti-Colisión de `correo_afiliados`:** Consulta en lote (`findUsersByEmails`). Si algún correo ya pertenece a un usuario `ACTIVE`, lanza `RpcException` **`409 Conflict`** (`"El correo X ya pertenece a un consultorio activo (...)"`).
2. **Registrante ya activo:** Si el correo del registrante ya está `ACTIVE`, lanza `409`.
3. **Transacción ACID (`connection.startSession()` + `session.withTransaction()`):**
   * Si el usuario **no** era invitado: genera `consultorioId` (`getNextConsultorioId(session)`), `nombre_consultorio = dto.nombre_consultorio ?? consultorioId` y rol `Super_Admin`.
   * Si **era** invitado: reutiliza el `consultorioId` y `nombre_consultorio` de la invitación, con el `rol` elegido (`Medico_Afiliado` por defecto).
   * Cifra el `refresh_token` (si llegó) y hace `upsertUserByEmail(...)` con `status: 'ACTIVE'`.
   * Si el rol es clínico (`Super_Admin` o `Medico_Afiliado`), crea el perfil en `profesionalesActivos` con el mismo `consultorioId` (si la cédula no existía).
   * Si **no** era invitado y envió `correo_afiliados`, pre-crea esos correos en `auth-users` con `status: 'INVITED'` (`preCreateAffiliates`).
   * Calcula `workspace.hasAffiliates`.
   * Si **cualquier escritura falla**, MongoDB revierte toda la transacción (no quedan usuarios huérfanos sin perfil médico).

### 4.3 Cifrado del Refresh Token ([`token-encryption.util.ts`](file:///Users/usuario/Desktop/nx-boilerplate/libs/backend/procedures-domain/src/lib/utils/token-encryption.util.ts))
* Algoritmo `aes-256-gcm`, IV aleatorio de 12 bytes y *auth tag* de 16 bytes. Formato almacenado: `ivHex:authTagHex:encryptedHex`.
* Clave derivada de `REFRESH_TOKEN_ENCRYPTION_KEY` (o `JWT_SECRET` como respaldo): si son 64 caracteres hexadecimales se usa directamente; en otro caso se deriva con `SHA-256`.

---

## 5. API Gateway: Endpoints, JWT y Extracción de Consultorio

### 5.1 Endpoints HTTP ([`auth.controller.ts`](file:///Users/usuario/Desktop/nx-boilerplate/services/api-gateway/src/controllers/auth.controller.ts) — `/api/auth`)
| Método | Ruta HTTP | DTO de Entrada | Patrón RabbitMQ | Timeout | Propósito |
|---|---|---|---|---|---|
| `POST` | `/api/auth/google/exchange` | `GoogleExchangeCodeDto` (`code`, `redirectUri?`) | `auth.google-exchange` | `10000ms` | Intercambia el `code` de Google por el perfil del usuario. Retorna `IGooglePreFillResponse` (`200`). Incluye `needsCalendarConsent: true` si el usuario nuevo no concedió refresh token. |
| `POST` | `/api/auth/register` | `CompleteRegistrationDto` | `auth.complete-registration` | `12000ms` | Valida el `onboardingToken` y completa el registro. Retorna `IAuthSessionResponse` (`201`). |
| `POST` | `/api/auth/google/reauthorize-calendar` | `ReauthorizeCalendarDto` (`code`, `redirectUri?`) + `Authorization` | `auth.update-calendar-token` | `10000ms` | Autorización incremental de Google Calendar (`calendar.events`): valida el JWT de la sesión activa, intercambia el código asegurando coincidencia de email y guarda el refresh token cifrado (`isCalendarLinked: true`). |
| `GET` | `/api/auth/session` | Header `Authorization: Bearer <token>` | `auth.get-session` | `10000ms` | Refresco ligero del estado de sesión (usuario, consultorio y `isCalendarLinked`) para sincronizar el cliente si el token fue revocado en background. |
| `POST` | `/api/auth/logout` | Header `Authorization: Bearer <token>` | `auth.user-logged-out` (`emit`) | *Asíncrono (`200`)* | Cierre de sesión con revocación en lista negra de Redis (`auth:blacklist:<sha256>`) con TTL dinámico y auditoría asíncrona hacia `procedures_queue`. |

### 5.2 Autorización Incremental y Resiliencia ante Revocación de Tokens
1. **Login Silencioso Recurrente:** El frontend inicia con `prompt=select_account` y scopes básicos (`openid email profile`). Google autentica en 1 segundo sin repetir pantallas de consentimiento de Calendar.
2. **Detección de Token Revocado en `scheduling-service`:** Cuando `GoogleCalendarAdapter` intenta operar y recibe un error `invalid_grant` de Google:
   * **Modo Degradado:** `createEvent` no arroja HTTP 500; retorna `null` y `BookingService` persiste la cita con `isCalendarSynced: false`.
   * **Evento Asíncrono de Dominio:** Emite `google.token.revoked` hacia `procedures_queue` con deduplicación por médico.
   * **Aislamiento:** `scheduling-service` no escribe directamente en `auth-users`.
3. **Listener en `procedures-service`:** Escucha `@EventPattern('google.token.revoked')` y desmarca silenciosamente `isCalendarLinked: false` eliminando el token cifrado revocado.
4. **Re-vinculación Incremental:** El médico recibe un aviso en el frontend y al aceptar se abre el flujo OAuth exclusivo con `prompt=consent`, `scope=calendar.events` e `include_granted_scopes=true`, consumiendo `POST /api/auth/google/reauthorize-calendar`.

### 5.2 Orquestación ([`auth-gateway.service.ts`](file:///Users/usuario/Desktop/nx-boilerplate/services/api-gateway/src/services/auth-gateway.service.ts))
* Instancia `google.auth.OAuth2(GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI)` y ejecuta `getToken({ code, redirect_uri })`. El `redirectUri` enviado por el frontend tiene prioridad sobre la variable de entorno (evita `redirect_uri_mismatch` entre `:4200` y `:4202`).
* **Modo de desarrollo simulado:** si `GOOGLE_CLIENT_ID` o `GOOGLE_CLIENT_SECRET` no están definidos, decodifica un `code` simulado (Base64 con `email`, `given_name`, etc.) para permitir pruebas sin credenciales reales de Google.
* Emite el **`accessToken`** (24 h) con payload `{ sub, email, cedula, consultorioId, rol }` para usuarios activos, o el **`onboardingToken`** (15 min) con `{ email, nombres, apellidos, avatarUrl, refreshToken }` para usuarios nuevos o invitados.

### 5.3 JWT sin dependencias externas ([`jwt.service.ts`](file:///Users/usuario/Desktop/nx-boilerplate/services/api-gateway/src/services/jwt.service.ts))
* Firma y verificación `HS256` con `node:crypto` (`createHmac`) y comparación en tiempo constante (`timingSafeEqual`) contra ataques de temporización.
* `verify()` lanza `UnauthorizedException` si el formato es inválido, la firma no coincide o el token expiró.
* Secreto: `JWT_SECRET`.

### 5.4 Extracción Transparente del Consultorio ([`current-consultorio.decorator.ts`](file:///Users/usuario/Desktop/nx-boilerplate/services/api-gateway/src/decorators/current-consultorio.decorator.ts))
El decorador `@CurrentConsultorio()` resuelve el `consultorioId` con el siguiente orden de precedencia:
1. `request.user.consultorioId` (si un guard previo lo pobló).
2. Payload del JWT en `Authorization: Bearer <token>`.
3. Header `X-Consultorio-Id`.
4. Fallback `'consultorio-default'` (datos previos a multi-tenancy).

> [!IMPORTANT]
> En esta fase el payload del JWT se **decodifica** para leer el `consultorioId` pero la firma aún no se verifica en cada petición (el `AuthGuard` queda para una fase posterior). Por ello el `consultorioId` es un mecanismo de **aislamiento de datos**, no de autorización.

### 5.5 Controladores filtrados por consultorio
| Controlador | Endpoints con `@CurrentConsultorio()` | Efecto |
|---|---|---|
| `DoctorsController` | `GET /api/doctors`, `POST /api/doctors` | Lista y crea profesionales solo del consultorio activo. |
| `ProceduresController` | `GET /api/procedures` (sin `doctorCedula`), `POST /api/procedures` | Lista y crea procedimientos del consultorio activo. |
| `PatientsController` | `GET /api/patients`, `POST /api/patients` | Lista y crea pacientes del consultorio activo. |

Los repositorios traducen `consultorioId` a filtros MongoDB; el valor `'consultorio-default'` también incluye documentos sin el campo (`$or: [{ consultorioId: 'consultorio-default' }, { consultorioId: { $exists: false } }]`).

### 5.6 CORS
En [`main.ts`](file:///Users/usuario/Desktop/nx-boilerplate/services/api-gateway/src/main.ts) se permiten los orígenes `http://localhost:4200` a `4205` y los headers `Content-Type`, `Authorization`, `Accept` y **`X-Consultorio-Id`** (necesario porque el interceptor del frontend lo adjunta a cada petición).

---

## 6. Google Calendar con OAuth Delegado ([`google-calendar.adapter.ts`](file:///Users/usuario/Desktop/nx-boilerplate/libs/backend/scheduling-domain/src/lib/adapters/google-calendar.adapter.ts))

`GoogleCalendarAdapter` resuelve el cliente de Google Calendar **por médico** (`getCalendarClient(doctorEmail)`):

1. **Prioridad 1 — OAuth delegado:** consulta `auth-users` mediante el read-model [`doctor-calendar-token.read-model.ts`](file:///Users/usuario/Desktop/nx-boilerplate/libs/backend/scheduling-domain/src/lib/schemas/doctor-calendar-token.read-model.ts). Si el médico tiene `isCalendarLinked: true` y `encryptedRefreshToken`, lo descifra con [`CalendarTokenDecryptUtil`](file:///Users/usuario/Desktop/nx-boilerplate/libs/backend/scheduling-domain/src/lib/utils/calendar-token-decrypt.util.ts) y crea un cliente `google.auth.OAuth2` con `setCredentials({ refresh_token })`.
2. **Prioridad 2 — Service Account (fallback):** si el médico no tiene token delegado (por ejemplo, datos de prueba antiguos), usa el cliente JWT de la Service Account (`GOOGLE_APPLICATION_CREDENTIALS` / `GOOGLE_SERVICE_ACCOUNT_EMAIL`).
3. Si no existe ninguna credencial válida, lanza `RpcException`.

Las operaciones `getEventsInRange`, `createEvent` y `updateEventStatus` usan este cliente resuelto por médico. El módulo [`scheduling-domain.module.ts`](file:///Users/usuario/Desktop/nx-boilerplate/libs/backend/scheduling-domain/src/lib/scheduling-domain.module.ts) registra el read-model y la utilidad de descifrado.

---

## 7. Catálogo de Patrones RabbitMQ (`procedures_queue`)

### [`AuthMessageController`](file:///Users/usuario/Desktop/nx-boilerplate/services/procedures-service/src/controllers/auth-message.controller.ts)
| Tipo | Patrón | Payload | Método de Dominio |
|---|---|---|---|
| `@MessagePattern` | `auth.google-exchange` | `{ email, given_name, family_name, picture?, refreshToken? }` | `googleExchange(payload)` |
| `@MessagePattern` | `auth.complete-registration` | `{ dto: CompleteRegistrationDto, googleProfile: { email, avatarUrl?, refreshToken? } }` | `completeRegistration(payload)` |

Patrones existentes con soporte de consultorio: `procedures.get-all` (`consultorioId`), `doctors.get-all` (`consultorioId`) y `patients.find-all` (`consultorioId`).

---

## 8. Contratos Compartidos

### A. Interfaces ([`auth.interface.ts`](file:///Users/usuario/Desktop/nx-boilerplate/libs/shared/api-interfaces/src/lib/auth.interface.ts))
`UserRole`, `UserAccountStatus`, `IAuthUser`, `IAuthWorkspace` (`consultorioId`, `nombre_consultorio`, `hasAffiliates?`), `IAuthSessionResponse`, `IGooglePreFillProfile`, `IGoogleInvitationContext`, `IGooglePreFillResponse` y `ICompleteRegistrationRequest`. Además `consultorioId?: string` en `IActiveProfessional`, `IProcedure`, `IPatientHistory`, `ICreatePatientRequest`, `IUpdatePatientRequest`, `IGetDoctorsQueryRequest` y los contratos de citas/historias.

### B. DTOs ([`auth.dto.ts`](file:///Users/usuario/Desktop/nx-boilerplate/libs/shared/dtos/src/lib/auth.dto.ts))
* `GoogleExchangeCodeDto`: `code` (obligatorio) y `redirectUri` (opcional).
* `CompleteRegistrationDto`: `onboardingToken`, `cedula` (7–15 dígitos), `nombres`, `apellidos`, `celular`, `profesion`, `specialtyCategory?`, `actoAdministrativo?`, `horarioTrabajo`, `nombre_consultorio?`, `correo_afiliados?` (lista de emails) y `rol?`.
* `consultorioId?` opcional en `CreateProfessionalDto`, `CreateProcedureDto`, `CreatePatientDto`, `GetDoctorsFilterDto`, `GetDoctorsMessageDto` y `GetProceduresMessageDto`.

---

## 9. Variables de Entorno

```bash
# Google OAuth 2.0 (inicio de sesión y calendario delegado)
GOOGLE_CLIENT_ID=<id>.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=GOCSPX-<secreto>
GOOGLE_REDIRECT_URI=http://localhost:4200/login

# Seguridad de sesión y cifrado de refresh tokens
JWT_SECRET=<clave-jwt>
REFRESH_TOKEN_ENCRYPTION_KEY=<clave-aes>

# Fallback de calendario (Service Account) — se conserva para médicos sin token delegado
USE_GOOGLE_CALENDAR=true
GOOGLE_APPLICATION_CREDENTIALS=<ruta-al-json-de-service-account>
GOOGLE_SERVICE_ACCOUNT_EMAIL=<bot>@<proyecto>.iam.gserviceaccount.com
```

> [!CAUTION]
> `.env`, los JSON de Service Account y los `client_secret*.json` están excluidos en [`.gitignore`](file:///Users/usuario/Desktop/nx-boilerplate/.gitignore). Nunca los subas al repositorio. Usa claves distintas y robustas para `JWT_SECRET` y `REFRESH_TOKEN_ENCRYPTION_KEY` fuera de desarrollo.

---

## 10. Pruebas Unitarias y Comandos de Verificación

```bash
# Dominio de procedimientos/usuarios (googleExchange, completeRegistration, cifrado)
./node_modules/.bin/vitest run --config libs/backend/procedures-domain/vite.config.mts

# API Gateway (JwtService, AuthController, AuthGatewayService, CurrentConsultorio)
./node_modules/.bin/vitest run --config services/api-gateway/vite.config.mts

# Dominio de agendamiento (descifrado de token de calendario)
./node_modules/.bin/vitest run --config libs/backend/scheduling-domain/vite.config.mts

# Verificar tipado estricto TypeScript
./node_modules/.bin/tsc -p libs/backend/procedures-domain/tsconfig.lib.json --noEmit
./node_modules/.bin/tsc -p services/api-gateway/tsconfig.app.json --noEmit

# Levantar los 4 microservicios en paralelo (script de package.json)
npm run serve:backend
```
