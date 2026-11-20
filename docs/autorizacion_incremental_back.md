# Autorización Incremental de Google Calendar — Plan Backend

> Base: [planificacion_oauth_autorizacion_incremental.md](file:///Users/usuario/Desktop/nx-boilerplate/docs/planificacion_oauth_autorizacion_incremental.md) (Fases 1, 2 y 3) contrastada contra el código actual.
> Skill gobernante: `nest-microservices`. Orden de capas según AGENTS.md: contratos → DTOs → dominio → transporte.

---

## 1. Estado actual vs. plan

| # | Elemento del plan | Estado en el repo | Veredicto |
|---|---|---|---|
| 1 | `IAuthUser.isCalendarLinked` | Ya existe en [auth.interface.ts](file:///Users/usuario/Desktop/nx-boilerplate/libs/shared/api-interfaces/src/lib/auth.interface.ts#L19) | ✅ Nada que hacer |
| 2 | `GoogleTokenRevokedEventDto` / `ReauthorizeCalendarDto` | No existen en [auth.dto.ts](file:///Users/usuario/Desktop/nx-boilerplate/libs/shared/dtos/src/lib/auth.dto.ts) | ➕ Crear |
| 3 | Detección `invalid_grant` en `GoogleCalendarAdapter` | No existe. `getBusyIntervals` captura todo y devuelve `isSynced:false` (degrada, pero **sin avisar**); `createEvent`/`updateEventStatus` lanzan `RpcException` (rompe agendamiento) | 🔧 Modificar |
| 4 | `ClientProxy` hacia `procedures_queue` en scheduling | **No existe**. [scheduling-domain.module.ts](file:///Users/usuario/Desktop/nx-boilerplate/libs/backend/scheduling-domain/src/lib/scheduling-domain.module.ts) solo registra Mongoose | ➕ Crear |
| 5 | `@EventPattern('google.token.revoked')` | No existe en [auth-message.controller.ts](file:///Users/usuario/Desktop/nx-boilerplate/services/procedures-service/src/controllers/auth-message.controller.ts) (solo `auth.google-exchange` y `auth.complete-registration`) | ➕ Crear |
| 6 | `markCalendarAsUnlinked(email)` | No existe en `ProceduresDomainService` | ➕ Crear |
| 7 | `googleExchange` retorna `isCalendarLinked` | Ya lo hace ([service L524](file:///Users/usuario/Desktop/nx-boilerplate/libs/backend/procedures-domain/src/lib/services/procedures-domain.service.ts#L524)) | ✅ |
| 8 | `POST /api/auth/google/reauthorize-calendar` + RPC `auth.update-calendar-token` | No existen en [auth.controller.ts](file:///Users/usuario/Desktop/nx-boilerplate/services/api-gateway/src/controllers/auth.controller.ts) | ➕ Crear |

---

## 2. Hallazgos que el plan original no contempla (importantes)

> [!WARNING]
> **H1 — El JWT del Gateway no se verifica en `@CurrentConsultorio()`.** [current-consultorio.decorator.ts](file:///Users/usuario/Desktop/nx-boilerplate/services/api-gateway/src/decorators/current-consultorio.decorator.ts) solo decodifica base64 el payload (sin firma) y cae a `X-Consultorio-Id`. Para `reauthorize-calendar`, que escribe un token cifrado asociado a un email, **no se puede confiar en eso**: el endpoint debe llamar a `JwtService.verify()` (ya existe en `AuthGatewayService`) y tomar el email de `sub`/`email` del token verificado. Nunca del body.

> [!WARNING]
> **H2 — `googleExchange` re-vincula en cada login con refresh token.** Hoy, si Google devuelve `refresh_token`, se sobreescribe y se fuerza `isCalendarLinked = true` ([L490-495](file:///Users/usuario/Desktop/nx-boilerplate/libs/backend/procedures-domain/src/lib/services/procedures-domain.service.ts#L490-L495)). Con `prompt=select_account` Google **no** devuelve refresh token si ya hubo consentimiento, así que el flag solo cambiará por revocación detectada o reautorización. Es el comportamiento deseado; se debe cubrir con test.

> [!WARNING]
> **H3 — Usuarios nuevos sin refresh token.** En el registro (`completeRegistration`) `isCalendarLinked = !!encryptedRefreshToken`. Si el front pasa a `select_account` para todos, un usuario **nuevo** (o uno invitado) entrará sin refresh token y quedará `isCalendarLinked:false`. Solución en §4 (señal `needsCalendarConsent` en el exchange) coordinada con el front.

> [!NOTE]
> **H4 — Fallback silencioso a Service Account.** `getCalendarClient` ante un fallo cae al cliente corporativo. Con token revocado, el adaptador debe distinguir: (a) token delegado inválido → emitir evento + modo degradado, (b) sin token delegado → comportamiento actual. Además, el `invalid_grant` ocurre en la **llamada** (`events.list/insert/patch`), no al construir el cliente, por lo que la detección va en los `catch` de los 3 métodos públicos.

> [!NOTE]
> **H5 — Escritura prohibida desde scheduling.** `scheduling-domain` ya lee `auth-users` mediante `DoctorCalendarTokenReadModel` (solo lectura). Se mantiene: el cambio de estado va **únicamente** por RabbitMQ (evento) hacia `procedures-service`.

---

## 3. Plan por fases

### Fase B1 — Contratos y DTOs (shared)

**`libs/shared/api-interfaces`**
- `auth.interface.ts`: añadir
  ```typescript
  export interface IGoogleTokenRevokedEvent { email: string; reason?: string; }
  export interface IReauthorizeCalendarRequest { code: string; redirectUri?: string; }
  export interface IReauthorizeCalendarResponse { isCalendarLinked: boolean; user: IAuthUser; }
  ```
- `IGooglePreFillResponse`: añadir `needsCalendarConsent?: boolean` (ver Fase B4).

**`libs/shared/dtos` → `auth.dto.ts`** (con `class-validator`)
```typescript
export class GoogleTokenRevokedEventDto implements IGoogleTokenRevokedEvent {
  @IsEmail() @IsNotEmpty() email!: string;
  @IsOptional() @IsString() reason?: string;
}
export class ReauthorizeCalendarDto implements IReauthorizeCalendarRequest {
  @IsString() @IsNotEmpty() code!: string;
  @IsOptional() @IsString() redirectUri?: string;
}
```
Exportar desde el barrel de `shared-dtos`.

### Fase B2 — Detección de revocación (`scheduling-domain`)

1. **Registrar cliente RMQ** en `SchedulingDomainModule` (`ClientsModule.registerAsync`, `Transport.RMQ`, nombre `PROCEDURES_SERVICE`, cola `process.env.RABBITMQ_PROCEDURES_QUEUE || 'procedures_queue'`, igual que el gateway). `@Optional()` en el adaptador para no romper specs ni el modo Mock.
2. **`GoogleCalendarAdapter`**:
   - Helper privado `isRevokedTokenError(error)`: `error.response?.data?.error === 'invalid_grant'` **o** `error.message` incluye `invalid_grant` **o** `error.code` 400/401 con origen OAuth (`error.response?.data?.error_description`). No tratar 403/404/429 como revocación.
   - Helper `handleRevocation(doctorEmail)`: `this.proceduresClient.emit('google.token.revoked', { email, reason: 'invalid_grant' })` (fire-and-forget, `try/catch` propio, con deduplicación en memoria por email durante ~5 min para no inundar la cola ante N slots/consultas).
   - `getEventsInRange` / `createEvent` / `updateEventStatus`: en el `catch`, si es revocación → `handleRevocation` y:
     - `getEventsInRange`: relanzar (ya lo absorbe `getBusyIntervals` → `isSynced:false`).
     - `createEvent`: **no lanzar 500**; retornar un id centinela vacío/`null` y que `BookingService` persista la cita con `isCalendarSynced:false`. Requiere revisar el contrato `ICalendarProvider.createEvent` (hoy `Promise<string>`) → ver Riesgo R1.
     - `updateEventStatus`: log + degradar sin lanzar.
3. Tests: `google-calendar.adapter.spec.ts` — caso `invalid_grant` emite evento y no lanza; caso 403 no emite; deduplicación.

### Fase B3 — Listener, dominio y reautorización (`procedures-service` + `procedures-domain`)

1. **`ProceduresRepository`**: método `markCalendarUnlinked(email)` → `updateOne({ email }, { $set: { isCalendarLinked: false }, $unset: { encryptedRefreshToken: 1 } })` (el plan pide `null`; `$unset` es más limpio con el schema opcional).
2. **`ProceduresDomainService`**:
   - `markCalendarAsUnlinked(email)`: normaliza email, invoca repo, log. Idempotente.
   - `updateCalendarToken(email, refreshToken)`: cifra con `TokenEncryptionUtil` (AES-256-GCM existente), `updateUserByEmail` con `{ encryptedRefreshToken, isCalendarLinked: true }`, retorna `IAuthUser` actualizado. Si el usuario no existe o no está `ACTIVE` → `RpcException`.
3. **`AuthMessageController`**:
   ```typescript
   @EventPattern('google.token.revoked')
   @UsePipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
   async onTokenRevoked(@Payload() dto: GoogleTokenRevokedEventDto) {
     await this.proceduresDomainService.markCalendarAsUnlinked(dto.email);
   }

   @MessagePattern('auth.update-calendar-token')
   async updateCalendarToken(@Payload() p: { email: string; refreshToken: string }) { ... }
   ```
   Lógica solo en dominio (regla: sin lógica en controladores). Errores con `RpcException`.

### Fase B4 — Gateway (`api-gateway`)

1. **`AuthController`**: `POST /api/auth/google/reauthorize-calendar` (`@HttpCode(200)`, `ReauthorizeCalendarDto`, header `Authorization`).
2. **`AuthGatewayService.reauthorizeCalendar(token, dto)`**:
   1. `jwtService.verify(token)` → email (H1). 401 si falla.
   2. `oauth2Client.getToken({ code, redirect_uri })` (reutilizar `effectiveRedirectUri`).
   3. Validar que `userinfo.email === email` del JWT (evita vincular el calendario de otra cuenta). 403 si difiere.
   4. Exigir `tokens.refresh_token`; si falta → 400 con mensaje claro (el front debe haber enviado `prompt=consent`).
   5. Validar que el scope concedido incluya `calendar` (`tokens.scope`); si el usuario desmarcó el permiso → 400 `CALENDAR_SCOPE_NOT_GRANTED`.
   6. `proceduresClient.send('auth.update-calendar-token', { email, refreshToken })` con `timeout`.
   7. Retornar `IReauthorizeCalendarResponse` y **re-firmar el JWT no es necesario** (el flag no vive en el token, vive en `user`).
3. **`exchangeGoogleCode` (H3)**: cuando `isRegistered:false` y no llegó `refreshToken`, devolver `needsCalendarConsent: true` para que el front reintente con `prompt=consent`. Cuando `isRegistered:true` no se necesita nada extra.
4. **Mock dev**: el modo sin credenciales debe tener un camino para `reauthorize-calendar` (aceptar `code` base64 como hoy) para que el flujo sea testeable sin Google Cloud.
5. **Seguridad adicional**: nunca loguear `code` ni tokens; rate-limit simple opcional.

### Fase B5 — Pruebas y documentación

| Capa | Spec |
|---|---|
| `google-calendar.adapter.spec.ts` | revocación emite evento, dedupe, 403 no emite |
| `procedures-domain.service.spec.ts` | `markCalendarAsUnlinked`, `updateCalendarToken`, login con select_account no pisa token |
| `auth-message.controller.spec.ts` | listener valida DTO |
| `auth-gateway.service.spec.ts` | reautorizar: JWT inválido, email distinto, sin refresh token, sin scope, OK |
| Docs | Actualizar [04-auth-sesion-multi-tenant.md](file:///Users/usuario/Desktop/nx-boilerplate/docs/documentacion-back/04-auth-sesion-multi-tenant.md), `00-api-gateway.md` (27 endpoints), `02-scheduling-service.md` |

Verificación: `npx nx test scheduling-domain procedures-domain api-gateway --no-interactive` y `npx nx build api-gateway scheduling-service procedures-service --no-interactive`.

---

## 4. Flujo resultante

```mermaid
sequenceDiagram
  participant FE as Front
  participant GW as api-gateway
  participant SCH as scheduling-service
  participant MQ as RabbitMQ
  participant PRO as procedures-service
  SCH->>SCH: Google responde invalid_grant
  SCH-->>MQ: emit google.token.revoked {email}
  MQ->>PRO: evento
  PRO->>PRO: isCalendarLinked=false, borra token
  FE->>GW: login (select_account)
  GW->>PRO: auth.google-exchange
  PRO-->>GW: user.isCalendarLinked=false
  GW-->>FE: sesión
  FE->>GW: POST reauthorize-calendar (Bearer + code)
  GW->>GW: verify JWT, valida email y scope
  GW->>PRO: auth.update-calendar-token
  PRO-->>GW: user.isCalendarLinked=true
```

## 5. Riesgos y decisiones abiertas

| ID | Riesgo / decisión | Propuesta |
|---|---|---|
| R1 | Cambiar el contrato de `ICalendarProvider.createEvent` para modo degradado | Retornar `string \| null`; `BookingService` guarda `isCalendarSynced:false` |
| R2 | Reenvío de eventos duplicados | Dedupe en memoria + `markCalendarAsUnlinked` idempotente |
| R3 | Fallback a Service Account puede crear eventos en un calendario ajeno al médico | Con revocación confirmada, **no** usar fallback para ese médico |
| R4 | JWT sin guard global | Verificación explícita en el endpoint nuevo; guard global queda como fase futura |
| R5 | Rama/entorno | Sugerido: nueva rama `feature-autorizacion-incremental-calendar` |

**Orden de ejecución sugerido:** B1 → B3 (dominio+listener) → B2 → B4 → B5. Estimación: ~1.5 días.
