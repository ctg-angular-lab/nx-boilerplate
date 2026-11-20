# Autorización Incremental de Google Calendar — Plan Frontend

> Base: [planificacion_oauth_autorizacion_incremental.md](file:///Users/usuario/Desktop/nx-boilerplate/docs/planificacion_oauth_autorizacion_incremental.md) (Fase 4) contrastada contra el código actual. Contraparte: [autorizacion_incremental_back.md](file:///Users/usuario/Desktop/nx-boilerplate/docs/autorizacion_incremental_back.md).
> Skills: `angular-ui-expert` (modal/UI), `angular-data-expert` (servicios, sesión).

---

## 1. Estado actual vs. plan

| # | Elemento del plan | Estado en el repo | Veredicto |
|---|---|---|---|
| 1 | Login con `prompt=select_account` | [auth-onboarding.service.ts L71-76](file:///Users/usuario/Desktop/nx-boilerplate/apps/login/src/app/services/auth-onboarding.service.ts#L71-L76): siempre `prompt=consent` + scope `.../auth/calendar` | 🔧 Modificar |
| 2 | Scope inicial `openid email profile` | Hoy incluye `calendar` siempre | 🔧 Modificar (con matiz, ver H1) |
| 3 | Detectar `session.user.isCalendarLinked === false` | `IAuthUser.isCalendarLinked` ya viaja en la sesión; `SessionStateService` ([session-state.service.ts](file:///Users/usuario/Desktop/nx-boilerplate/libs/shared/data-access/src/lib/services/session-state.service.ts)) lo persiste en `localStorage`, pero nada lo consume | ➕ Crear lectura |
| 4 | Modal de re-vinculación | No existe | ➕ Crear |
| 5 | Callback con `state=reauthorize` hacia `POST /api/auth/google/reauthorize-calendar` | `oauth_state` es solo UUID CSRF; `entry.ts` ([L49-56](file:///Users/usuario/Desktop/nx-boilerplate/apps/login/src/app/remote-entry/entry.ts#L49-L56)) siempre llama a `exchangeGoogleCode` | 🔧 Modificar |
| 6 | Endpoint backend | No existe (ver plan back) | ⏳ Dependencia |

---

## 2. Hallazgos que el plan original no contempla

> [!WARNING]
> **H1 — Usuarios nuevos necesitan consentimiento de Calendar desde el primer login.** Con `select_account` y scopes básicos Google no entrega `refresh_token`; el onboarding quedaría con `isCalendarLinked:false` y el modal saltaría de inmediato tras registrarse. Estrategia propuesta (coordinada con back, `needsCalendarConsent`):
> 1. Login estándar: `prompt=select_account`, scope `openid email profile`.
> 2. Si la respuesta es `isRegistered:false` y `needsCalendarConsent:true` → relanzar OAuth con `prompt=consent` + scope calendar y `state` de tipo `onboarding`, **antes** de mostrar el formulario.
> 3. Si `isRegistered:true` → sesión directa, sin pantallas extra.

> [!WARNING]
> **H2 — El `state` hoy solo es CSRF.** Hay que codificar el *propósito* del flujo sin romper la validación: guardar en `sessionStorage` un objeto `{ nonce, purpose: 'login' | 'onboarding' | 'reauthorize' }` y enviar solo el `nonce` por la URL. Así no se puede forjar `purpose` desde la query string. `entry.ts` lee el propósito guardado, no el de la URL.

> [!NOTE]
> **H3 — El callback vive en `/login`, un MFE aparte del shell.** El modal debe poder abrirse desde cualquier ruta (dashboard, agenda), por lo que **la detección + modal pertenecen al `app-shell`** ([app.ts](file:///Users/usuario/Desktop/nx-boilerplate/app-shell/src/app/app.ts)), mientras que el **intercambio del `code` de reautorización** ocurre en `apps/login` (única ruta registrada como redirect URI, evita dar de alta nuevas URIs en Google Cloud).

> [!NOTE]
> **H4 — Sesión en `localStorage` queda obsoleta.** `isCalendarLinked` se guarda al login; si el backend lo pone en `false` por revocación mientras hay sesión abierta, el front no lo sabe hasta el siguiente login. Se necesita refrescar el flag (ver Fase F4).

> [!NOTE]
> **H5 — Incremental real.** Añadir `include_granted_scopes=true` en la URL de reautorización para que Google conserve scopes ya concedidos (es lo que hace "incremental" la autorización).

> [!NOTE]
> **H6 — Rol.** El plan limita el modal a `Super_Admin` y `Medico_Afiliado`; `Recepcionista` no tiene calendario propio, no se le muestra.

---

## 3. Plan por fases

### Fase F1 — Modelo y servicio de OAuth (`apps/login`)

Archivo: `auth-onboarding.service.ts` (o extraer `GoogleOAuthUrlBuilder` en `libs/shared/data-access` si lo reutiliza el shell).

- Nuevo tipo `OAuthPurpose = 'login' | 'onboarding' | 'reauthorize'`.
- `initiateGoogleLogin(purpose = 'login')`:
  - `login`: `scope=openid email profile`, `prompt=select_account`, `access_type=offline`.
  - `onboarding` / `reauthorize`: `scope=openid email profile https://www.googleapis.com/auth/calendar.events` (alinear con el scope que valida back; hoy el adaptador usa `calendar`), `prompt=consent`, `access_type=offline`, `include_granted_scopes=true`.
  - `login_hint=<email>` en `reauthorize` para evitar elegir otra cuenta.
  - `sessionStorage.oauth_state = JSON { nonce, purpose }`; URL lleva solo `state=nonce`.
- Modo mock sin `GOOGLE_CLIENT_ID`: conservar el atajo con `code` base64 para los tres propósitos.
- `exchangeGoogleCode(code, state)`: parsear el objeto guardado, validar `nonce`, y despachar por `purpose`.
- Nuevo `reauthorizeCalendar(code)` → `POST /api/auth/google/reauthorize-calendar` (el `sessionTokenInterceptor` ya adjunta `Authorization`); al éxito: `sessionState.updateUser({ isCalendarLinked: true })` y navegar a la ruta previa (guardar `returnUrl` en `sessionStorage`).
- Manejo de `needsCalendarConsent` en el exchange (H1).
- Errores: `CALENDAR_SCOPE_NOT_GRANTED` → mensaje "Debes aceptar el permiso de calendario"; mantener sesión activa.

### Fase F2 — `SessionStateService` (`libs/shared/data-access`)

- Añadir `updateUser(partial: Partial<IAuthUser>)` que actualiza el signal y `localStorage`.
- Computed `needsCalendarRelink = computed(() => user && !user.isCalendarLinked && user.rol !== 'Recepcionista')`.
- Tests unitarios del computed por rol.

### Fase F3 — Modal de re-vinculación (`libs/shared/layouts` + `app-shell`)

- Componente tonto `CalendarRelinkModalComponent` (standalone, `MatDialog`, MD3, solo tokens `--sys-color-*`, `@if`, `input()/output()`), en `libs/shared/layouts`.
  - Texto: *"Tu conexión con Google Calendar ha expirado o fue revocada. Vincula tu calendario nuevamente para sincronizar tus citas"*.
  - Acciones: **Vincular Calendario** (emite `confirm`), **Más tarde** (emite `dismiss`).
- Smart en `app-shell`: `effect()` sobre `needsCalendarRelink` abre el modal una vez por sesión de navegador (flag en `sessionStorage` para no insistir tras "Más tarde"; reaparece en el próximo login). En "Vincular": guarda `returnUrl` y llama `initiateGoogleLogin('reauthorize')`.
- Indicador persistente no intrusivo (chip/banner en toolbar "Calendario desvinculado") para quien pulsó "Más tarde".

### Fase F4 — Refresco del estado (H4)

Opciones (decidir con el equipo):
- **A (recomendada, mínima):** refrescar `isCalendarLinked` al cargar el shell y al volver a la pestaña (`visibilitychange`) usando un endpoint ligero de sesión (`GET /api/auth/session`, a coordinar con back; hoy no existe — la doc previa lo menciona como futuro).
- **B:** aprovechar la respuesta del agendamiento: si el back devuelve `isCalendarSynced:false`, marcar `needsCalendarRelink` en caliente.

### Fase F5 — Pruebas y documentación

| Pieza | Spec |
|---|---|
| `auth-onboarding.service.spec.ts` | URL por propósito (scopes/prompt), `state` JSON, CSRF inválido, `needsCalendarConsent`, reautorización OK/error |
| `session-state.service.spec.ts` | `updateUser`, `needsCalendarRelink` por rol |
| `calendar-relink-modal.component.spec.ts` | textos y eventos |
| `app-shell` spec | abre modal solo si procede, no repite |
| Docs | Actualizar [login.md](file:///Users/usuario/Desktop/nx-boilerplate/docs/documentacion-front/login.md) y [app-shell.md](file:///Users/usuario/Desktop/nx-boilerplate/docs/documentacion-front/app-shell.md) |

Verificación: `npx nx test login app-shell data-access layouts --no-interactive` y `npx nx build app-shell --no-interactive`.

---

## 4. Flujo resultante

```mermaid
flowchart TD
  A[Login: select_account, scopes basicos] --> B{Exchange}
  B -->|registrado| C[Sesion directa]
  B -->|nuevo + needsCalendarConsent| D[OAuth consent + calendar] --> E[Onboarding]
  C --> F{isCalendarLinked?}
  F -->|true| G[Operacion normal]
  F -->|false + rol medico| H[Modal re-vinculacion]
  H -->|Vincular| I[OAuth consent, include_granted_scopes] --> J[/login callback purpose=reauthorize/]
  J --> K[POST reauthorize-calendar] --> G
  H -->|Mas tarde| L[Chip persistente en toolbar]
```

## 5. Riesgos y decisiones abiertas

| ID | Tema | Propuesta |
|---|---|---|
| R1 | Scope `calendar` vs `calendar.events` | Unificar front/back; `calendar.events` es el mínimo necesario |
| R2 | Consentimiento granular de Google (usuario puede desmarcar Calendar) | Back valida `tokens.scope`; front muestra error accionable |
| R3 | Redirect URI | Reutilizar `/login`; sin cambios en Google Cloud |
| R4 | Endpoint `GET /api/auth/session` para F4 | Confirmar con back (opción A) |
| R5 | Dependencia | F1–F3 pueden desarrollarse con mock; integración real requiere back B3/B4 |

**Orden sugerido:** F2 → F1 → F3 → F4 → F5. Estimación: ~1.5 días (en paralelo con back).
