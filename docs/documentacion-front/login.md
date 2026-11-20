# Login y Onboarding (MFE `Login`)

> **Ficha Técnica del Módulo**  
> * **Ubicación en Monorepo:** `apps/login` (nombre Nx: `Login`)  
> * **Tipo de Módulo:** MFE Angular 21+ (Remote de Module Federation, Standalone + Zoneless + Signals)  
> * **Tags Nx (`project.json`):** `["scope:frontend", "type:app"]`  
> * **Puerto de Desarrollo:** `4202` (`serve`)  
> * **Ruta en Host (`app-shell`):** `http://localhost:4200/login` (alias `/Login`)  
> * **Estado:** Activo / Implementado (Inicio de sesión con Google OAuth 2.0, protección CSRF con `state`, onboarding de consultorio nuevo o de usuario invitado)  
> * **Nexo Padre:** [Volver a `app-shell.md`](./app-shell.md) | **Backend Relacionado:** [`04-auth-sesion-multi-tenant.md`](../documentacion-back/04-auth-sesion-multi-tenant.md)  
> * **Configuración Externa (Google Cloud):** [`configuracion-google-clooud.md`](../configuracion-google-clooud.md)

---

## 1. Propósito y Alcance de Negocio

El microfrontend **`Login`** es la puerta de entrada de los profesionales al sistema. Permite iniciar sesión con una cuenta de Google (Gmail) y, si el usuario es nuevo o fue invitado, completar su registro:

1. **Acceso Federado con Google:** Tarjeta MD3 con el botón **"Ingresar con cuenta de Gmail"** (`GoogleLoginCardComponent`).
2. **Protección contra OAuth Login CSRF:** Antes de redirigir a Google se genera un `state = crypto.randomUUID()` guardado en `sessionStorage` (`oauth_state`). Al volver, el `state` recibido debe coincidir exactamente; de lo contrario se aborta el flujo mostrando un error de seguridad.
3. **Bifurcación Automática según el Estado del Usuario:**
   * **Usuario ya registrado (`isRegistered: true`):** Se guarda la sesión y se navega a `/dashboard`.
   * **Usuario nuevo o invitado (`isRegistered: false`):** Se muestra el formulario de onboarding con los datos de Google prellenados.
4. **Onboarding de Consultorio o Afiliación (`OnboardingFormComponent`):** Formulario reactivo de dos columnas que registra al profesional y, si es un usuario nuevo, crea su consultorio (`consultorio-XXX`). Si fue invitado, se une al consultorio anfitrión eligiendo su rol.
5. **Invitación Opcional de Colaboradores:** Un *switch* (`mat-slide-toggle`, inactivo por defecto) permite al usuario nuevo habilitar la lista de correos afiliados. Si no lo activa, trabaja con su **propio calendario** (consultorio unipersonal).

---

## 2. Diagrama de Flujo del MFE

```mermaid
flowchart TD
    Start["Usuario ingresa a /login"] --> CheckParams{"¿Viene ?code= y ?state=?"}

    CheckParams -- No --> Welcome["GoogleLoginCardComponent\n('Ingresar con cuenta de Gmail')"]
    Welcome -->|"Clic"| GenState["state = crypto.randomUUID()\nsessionStorage.oauth_state"]
    GenState --> Google["Google OAuth 2.0\n(scopes openid email profile calendar,\naccess_type=offline, prompt=consent)"]
    Google -->|"/login?code=...&state=..."| CheckParams

    CheckParams -- Sí --> Clean["history.replaceState (limpia la URL)"]
    Clean --> Validate{"¿state coincide?"}
    Validate -- No --> CSRF["Error de seguridad (CSRF)\nVuelve a WELCOME"]
    Validate -- Sí --> Exchange["POST /api/auth/google/exchange\n{ code, redirectUri }"]
    Exchange --> Registered{"¿isRegistered?"}

    Registered -- Sí --> Save["SessionStateService.setSession()\nRouter.navigate(['/dashboard'])"]
    Registered -- No --> Onboarding["OnboardingFormComponent\n(prefill + invitation)"]
    Onboarding -->|"Enviar"| Register["POST /api/auth/register\n{ onboardingToken, ...formData }"]
    Register --> Save
```

---

## 3. Componentes y Capa de Presentación

### 3.1 `RemoteEntryComponent` (Orquestador)
* **Ubicación:** [`apps/login/src/app/remote-entry/entry.ts`](file:///Users/usuario/Desktop/nx-boilerplate/apps/login/src/app/remote-entry/entry.ts) (selector `app-login-entry`)
* **Responsabilidad:**
  * En `ngOnInit()` detecta `?code=` y `?state=` en la URL (callback de Google), limpia los parámetros con `window.history.replaceState` (evita reenvíos al recargar) e invoca `exchangeGoogleCode(code, state)`.
  * Conmuta reactivamente según `flowStage()`: `WELCOME`/`EXCHANGING_CODE` → `GoogleLoginCardComponent`; `ONBOARDING_FORM`/`SUBMITTING` → `OnboardingFormComponent`.
* **Rutas:** [`app.routes.ts`](file:///Users/usuario/Desktop/nx-boilerplate/apps/login/src/app/app.routes.ts) expone `''` y `'login'` para que el MFE funcione tanto aislado (`:4202/login`) como dentro del Host.

### 3.2 `GoogleLoginCardComponent` (Tarjeta de Acceso)
* **Ubicación:** [`apps/login/src/app/components/google-login-card/google-login-card.component.ts`](file:///Users/usuario/Desktop/nx-boilerplate/apps/login/src/app/components/google-login-card/google-login-card.component.ts)
* **Características:** `mat-card` MD3 con identidad de la plataforma, texto *"Inicia sesión con tu cuenta corporativa o personal de Google(Gmail)"*, botón con el logotipo oficial de Google, *spinner* de verificación en `EXCHANGING_CODE` y banner de error (`errorMessage`) ante fallos o discrepancia CSRF.

### 3.3 `OnboardingFormComponent` (Formulario de Registro)
* **Ubicación:** [`apps/login/src/app/components/onboarding-form/onboarding-form.component.ts`](file:///Users/usuario/Desktop/nx-boilerplate/apps/login/src/app/components/onboarding-form/onboarding-form.component.ts)
* **Encabezado:** Avatar de Google (con `referrerpolicy="no-referrer"` y *fallback* a icono si la imagen falla, ya que `lh3.googleusercontent.com` bloquea el `Referer` de `localhost`) y subtítulo *"Completa los datos para personalizar tu espacio de trabajo."* (o mensaje de invitación al consultorio anfitrión).
* **Columna 1 — Datos del Profesional:** `email` (solo lectura, verificado por Google), `nombres`, `apellidos`, `cedula` (7–15 dígitos), `celular`, especialidad (`specialtyCategoryId`, sincroniza `profesion`), `profesion` y `actoAdministrativo` (opcional).
* **Columna 2 — Consultorio:**
  * **Usuario nuevo:** `nombre_consultorio` (opcional; si se omite se asigna `consultorio-XXX`) y *switch* **"Invitar Colaboradores / Médicos Afiliados"** (`enableAffiliates`, por defecto `false`). Al activarlo se muestra el campo de correo con un botón circular `+` (`add-affiliate-btn`, 48 px) y la lista de correos como `mat-chip-row`. Al desactivarlo se limpia la lista.
  * **Usuario invitado:** insignia con el `nombre_consultorio` anfitrión y selector `rol` (`Medico_Afiliado` o `Recepcionista`).
  * **Horario laboral base:** Tarjeta informativa (Lunes a Viernes, 08:00–17:00, receso 12:00–13:00) enviada como `horarioTrabajo` por defecto; se puede ajustar luego desde la agenda.
* **Envío (`onSubmit`):** Construye `ICompleteRegistrationRequest`; `correo_afiliados` solo se envía si el *switch* está activo y hay correos.
* **Estilo:** Campos con `<mat-hint>` usan la clase `.has-hint` (`margin-bottom: 10px`).

---

### 4. Servicio de Orquestación (`AuthOnboardingService` y `GoogleOAuthService`)

* **Ubicación:** [`apps/login/src/app/services/auth-onboarding.service.ts`](file:///Users/usuario/Desktop/nx-boilerplate/apps/login/src/app/services/auth-onboarding.service.ts) y [`libs/shared/data-access/src/lib/services/google-oauth.service.ts`](file:///Users/usuario/Desktop/nx-boilerplate/libs/shared/data-access/src/lib/services/google-oauth.service.ts).
* **Señales Expuestas:** `flowStage` (`'WELCOME' | 'EXCHANGING_CODE' | 'ONBOARDING_FORM' | 'SUBMITTING'`), `onboardingToken`, `prefill`, `invitation`, `categories`, `areaCodes`, `errorMessage`, `isLoadingCatalogs`.
* **Manejo de Propósitos OAuth (`OAuthPurpose`):**
  * **`login` (Recurrente silencioso):** `prompt=select_account`, scopes básicos `openid email profile`. Ocurre en un segundo sin pantallas de consentimiento repetitivas.
  * **`onboarding` (Usuario nuevo):** Si el exchange indica `needsCalendarConsent: true`, relanza OAuth con `prompt=consent` y `scope=calendar.events` para asegurar la entrega del `refresh_token` antes de mostrar el formulario.
  * **`reauthorize` (Autorización incremental):** Disparado cuando el calendario del médico fue revocado; usa `prompt=consent`, `scope=calendar.events`, `include_granted_scopes=true` y `login_hint` fijado a la cuenta activa.
* **Métodos principales:**
  * `initiateGoogleLogin()`: inicia el flujo con `GoogleOAuthService.start('login')`.
  * `exchangeGoogleCode(code, returnedState)`: valida el nonce de un solo uso en `sessionStorage` recuperando el propósito legítimo; despacha hacia inicio de sesión, onboarding o `completeCalendarReauthorization(code)`.
  * `loadCatalogs()`: carga `GET /api/categories` y `GET /api/area-codes`.
  * `completeRegistration(formData)`: llama `POST /api/auth/register` con el `onboardingToken`, guarda la sesión y navega a `/dashboard`. Ante un `409` (correo afiliado ya perteneciente a otro consultorio) conserva el formulario y muestra el mensaje en `errorMessage`.
* **Comunicación HTTP:** Usa `HttpClient` con la URL base del token `API_BASE_URL` (`http://localhost:3000`) y **desempaqueta el campo `data`** del sobre `IApiResponse<T>` del Gateway (`unwrapData`).
* **Operaciones HTTP Conectadas al API Gateway ([`00-api-gateway.md`](../documentacion-back/00-api-gateway.md)):** `POST /api/auth/google/exchange`, `POST /api/auth/register`, `GET /api/categories`, `GET /api/area-codes`.

---

## 5. Configuración Requerida

* **`window.GOOGLE_CLIENT_ID`:** Debe definirse en el `<head>` de [`apps/login/src/index.html`](file:///Users/usuario/Desktop/nx-boilerplate/apps/login/src/index.html) y [`app-shell/src/index.html`](file:///Users/usuario/Desktop/nx-boilerplate/app-shell/src/index.html) (el `client_id` de OAuth es público; el *secret* vive solo en el backend).
* **Orígenes y URIs de redirección en Google Cloud:** `http://localhost:4200` y `http://localhost:4202` como orígenes JavaScript autorizados, y `http://localhost:4200/login` y `http://localhost:4202/login` como URIs de redirección. Un `Error 400: redirect_uri_mismatch` indica que alguna URI no está registrada exactamente (sin `/` final).
* **CORS:** El API Gateway debe permitir el header `X-Consultorio-Id` (ver [`00-api-gateway.md`](../documentacion-back/00-api-gateway.md)).

---

## 6. Pruebas Unitarias y Comandos de Verificación (Nx)

```bash
# Servir el MFE de forma aislada (puerto 4202)
npx nx serve Login

# Ejecutar suite de pruebas unitarias (Vitest)
./node_modules/.bin/vitest run --config apps/login/vite.config.mts

# Verificar tipado estricto TypeScript
./node_modules/.bin/tsc -p apps/login/tsconfig.app.json --noEmit

# Compilar para producción
npx nx build Login
```

* `auth-onboarding.service.spec.ts` (6 pruebas): generación del `state`, rechazo por discrepancia CSRF, login directo a `/dashboard`, transición al formulario y registro.
* `google-login-card.component.spec.ts` (4 pruebas): renderizado, clic en el botón, banner de error y estado de carga.
