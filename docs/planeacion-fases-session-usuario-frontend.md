# Planeación por Fases — Módulo de Inicio de Sesión y Registro de Consultorio (Frontend MFE `login`)

> **Ficha Técnica de la Planeación Frontend**  
> * **Documento Origen Analizado:** [`docs/planeacion-login.md`](./planeacion-login.md)  
> * **Módulo Objetivo:** `apps/login` (Puerto `4202`, Ruta en Host: `/login`) + Capa transversal en `@nx-boilerplate/data-access` y `@nx-boilerplate/layouts`  
> * **Stack:** Angular 21+ Standalone, Zoneless, Signals (`input()`, `output()`, `computed()`), Angular Material MD3 y Design Tokens (`--sys-color-*`).  
> * **Fuera de Alcance (Fase Posterior):** `AuthGuard` de bloqueo de rutas en `app-shell` y lógica de silent refresh periódico de tokens.  
> * **Documento Par Backend:** [`planeacion-fases-session-usuario-backend.md`](./planeacion-fases-session-usuario-backend.md)

---

## 1. Análisis de UX / Arquitectura Frontend y Mejoras al Flujo

Al contrastar el flujo descrito en [`planeacion-login.md`](./planeacion-login.md) con los componentes ya construidos en `@nx-boilerplate/layouts` y el MFE [`lista-profesionales`](./documentacion-front/lista-profesionales.md), proponemos las siguientes mejoras para mantener la consistencia visual MD3 y reducir la carga cognitiva del médico:

### Mejora 1: Reutilización de los Pasos Dumb de `@nx-boilerplate/layouts` en el Registro
* **Por qué es importante:** El paso `3.2` establece que *"el formulario de datos de registro debe responder a los datos requeridos a la interface de profesionales Activos"* (`cedula`, `nombres`, `apellidos`, `email`, `profesion`/`specialtyCategory`, `actoAdministrativo`, `horarioTrabajo`) más los campos de consultorio (`nombre_consultorio`, `correo_afiliados`, `rol`).
* **En qué consiste la mejora:** Si mostráramos los 12+ campos en una sola pantalla plana, el formulario sería abrumador. En cambio, podemos reutilizar y extender los bloques modulares de `@nx-boilerplate/layouts` (`StepProfessionalInfoComponent`, `StepProfessionalScheduleComponent`) dentro de un **Stepper de Onboarding de 3 pasos rápidos** tras el clic en Google:
  1. **Paso 1 — Perfil Profesional (Prellenado por Google):** Muestra `email` (readonly, verificado por Google), `nombres` y `apellidos` (autocompletados desde Google), `cedula`, `celular` (con selector de indicativo `area_codes`), `specialtyCategory` (select de `categoriaMedica`) y `actoAdministrativo`.
  2. **Paso 2 — Configuración del Consultorio y Equipo (o Rol si es Invitado):**
     * **Si es Creador (`!isInvited`):** Muestra el input `nombre_consultorio` (con hint *"Si lo dejas en blanco se asignará automáticamente ej. consultorio-001"*) y un campo interactivo de **`MatChips` (`mat-chip-grid`)** para agregar múltiples correos en `correo_afiliados` validando formato de email al presionar `Enter` o coma. El campo `rol` permanece oculto y se fija internamente como `'Super_Admin'`.
     * **Si es Invitado (`isInvited === true`):** Muestra un banner informativo indicando *"Has sido invitado al consultorio: **[Nombre Consultorio]**"*, oculta `nombre_consultorio` y `correo_afiliados`, y muestra el **`mat-select` obligatorio de `rol`** (`Medico_Afiliado` / `Recepcionista`).
  3. **Paso 3 — Jornada Laboral Base:** Preconfigura por defecto Lunes a Viernes de `08:00` a `17:00` (listo para dar clic en *"Crear Consultorio e Ingresar"* en 1 segundo, o ajustarlo si el profesional lo desea).

### Mejora 2: Estado de Sesión Transversal (`SessionStateService`) e Interceptor de Consultorio
* **Por qué es importante:** Una vez el usuario inicia sesión y es redirigido al `/dashboard` (Paso 6), todos los demás MFEs (`dashboard`, `agendador-citas`, `lista-profesionales`, `procedimientos-medicos`, `historial-pacientes`) deben operar bajo el `consultorioId` del usuario autenticado.
* **En qué consiste la mejora:**
  * Crear `SessionStateService` en `@nx-boilerplate/data-access` (`providedIn: 'root'`), el cual persiste `{ accessToken, user, workspace }` en `localStorage` y expone señales reactivas (`currentUser()`, `currentConsultorioId()`, `nombreConsultorio()`, `isSuperAdmin()`).
  * Agregar un interceptor funcional `sessionTokenInterceptor` en `app-shell/src/app/app.config.ts` que adjunte automáticamente el header `Authorization: Bearer <accessToken>` y `X-Consultorio-Id: <consultorioId>` en todas las peticiones salientes de `ApiClientService`.
  * **Impacto en el workflow:** Ninguno de los 5 MFEs existentes tendrá que ser modificado en sus servicios internos para enviar el `consultorioId`; el interceptor y el API Gateway filtrarán los datos del consultorio de forma 100% transparente.

### Mejora 3: Indicador de Consultorio Activo en el `MatToolbar` del `app-shell`
* **En qué consiste la mejora:** En la barra superior del `app-shell` (donde hoy dice de forma estática *"Dras Botero"*), enlazar reactivamente la señal `sessionState.nombreConsultorio() || 'Dras Botero'` junto con el avatar/nombre del usuario en sesión y un botón rápido para ir a `/login` o cambiar de cuenta.
* **Impacto en el workflow:** El médico o afiliado tiene confirmación visual inmediata de en qué consultorio está trabajando tras ser redirigido al Dashboard.

---

## 2. Diagrama de Flujo de Componentes y Estados (Frontend)

```mermaid
graph TD
    subgraph App_Shell ["app-shell (Host :4200)"]
        Toolbar["MatToolbar\n(Muestra nombre_consultorio + usuario activo)"]
        Interceptor["sessionTokenInterceptor\n(Inyecta Authorization Bearer + X-Consultorio-Id)"]
        SSOT_Session["SessionStateService\n(@nx-boilerplate/data-access)"]
    end

    subgraph MFE_Login ["apps/login (Remote :4202 -> /login)"]
        Entry["LoginEntryComponent\n(Máquina de Estados Visual: 'WELCOME' | 'ONBOARDING_FORM')"]
        
        subgraph View_Welcome ["Estado 1: Tarjeta de Bienvenida"]
            BtnGoogle["Botón 'Ingresar con cuenta de Gmail'\n(Redirección/Popup Google OAuth2)"]
        end

        subgraph View_Onboarding ["Estado 2: Formulario de Registro Prellenado"]
            Step1["Paso 1: Perfil Profesional\n(Prellenado: email, nombres, apellidos + cédula, especialidad, acto admin)"]
            Step2["Paso 2: Consultorio y Rol\n(Creador: nombre_consultorio + Chips correo_afiliados)\n(Invitado: Select obligatorio de Rol)"]
            Step3["Paso 3: Jornada Laboral Base\n(StepProfessionalScheduleComponent)"]
        end
    end

    Entry --> View_Welcome
    BtnGoogle -->|"Retorna ?code= de Google\nPOST /api/auth/google/exchange"| CheckReg{"¿isRegistered?"}
    
    CheckReg -->|"true (Usuario existente)"| SaveSession["SessionStateService.setSession()\nRouter.navigate(['/dashboard'])"]
    CheckReg -->|"false (Nuevo o Invitado)"| View_Onboarding
    
    View_Onboarding --> Step1 --> Step2 --> Step3
    Step3 -->|"Click 'Crear Cuenta / Ingresar'\nPOST /api/auth/register"| SaveSession
```

---

## 3. Planificación de Implementación Frontend por Fases

### Fase 1: Capa de Datos y Sesión Compartida (`@nx-boilerplate/data-access`)

1. **Crear `libs/shared/data-access/src/lib/services/session-state.service.ts`:**
   * Gestiona el estado reactivo de la sesión activa para todo el monorepo (Host y Remotes):
     * `#session = signal<IAuthSessionResponse | null>(this.loadFromStorage())`
     * `readonly currentUser = computed(() => this.#session()?.user ?? null)`
     * `readonly currentWorkspace = computed(() => this.#session()?.workspace ?? null)`
     * `readonly consultorioId = computed(() => this.#session()?.workspace.consultorioId ?? null)`
     * `readonly accessToken = computed(() => this.#session()?.accessToken ?? null)`
     * `readonly isAuthenticated = computed(() => !!this.#session()?.accessToken)`
   * Métodos públicos:
     * `setSession(session: IAuthSessionResponse): void` (guarda en señal y en `localStorage` bajo la clave `nx_clinic_session`).
     * `clearSession(): void` (limpia estado al cerrar sesión o cambiar de consultorio).
2. **Crear `libs/shared/data-access/src/lib/interceptors/session-token.interceptor.ts`:**
   * Interceptor funcional (`HttpInterceptorFn`) que lee `sessionState.accessToken()` y `sessionState.consultorioId()`. Si existen, clona el `HttpRequest` agregando los encabezados `Authorization: Bearer ...` y `X-Consultorio-Id: ...`.
   * Registrarlo en `app-shell/src/app/app.config.ts` junto a `loaderInterceptor`:
     `provideHttpClient(withInterceptors([sessionTokenInterceptor, loaderInterceptor]))`.

---

### Fase 2: Servicio de Orquestación del MFE Login (`apps/login`)

1. **Crear `apps/login/src/app/services/auth-onboarding.service.ts`:**
   * Consume `ApiClientService` y `SessionStateService`.
   * **Señales de Estado del Flujo:**
     * `flowStage = signal<'WELCOME' | 'EXCHANGING_CODE' | 'ONBOARDING_FORM'>('WELCOME')`
     * `onboardingToken = signal<string | null>(null)`
     * `prefillData = signal<IGooglePreFillResponse['prefill'] | null>(null)`
     * `invitationContext = signal<IGooglePreFillResponse['invitation'] | null>(null)`
     * `categories = signal<IMedicalCategory[]>([])`
     * `areaCodes = signal<IAreaCode[]>([])`
     * `isSubmitting = signal<boolean>(false)`
     * `error = signal<string | null>(null)`
   * **Métodos de Integración:**
     * `initiateGoogleLogin()`:
       * Genera un token criptográfico anti-CSRF: `const state = crypto.randomUUID()` y lo almacena en `sessionStorage.setItem('oauth_state', state)`.
       * Construye la URL de autorización de Google OAuth 2.0 con:
         * `client_id`
         * `redirect_uri: window.location.origin + '/login'`
         * `response_type: 'code'`
         * `scope: 'openid email profile https://www.googleapis.com/auth/calendar'`
         * `access_type: 'offline'`
         * `prompt: 'consent'`
         * `state` *(Protección contra OAuth Login CSRF)*.
     * `exchangeGoogleCode(code: string, returnedState: string | null)`:
       * **Verificación CSRF:** Compara `returnedState` contra `sessionStorage.getItem('oauth_state')` y elimina la clave de `sessionStorage`. Si no coinciden o falta el `state`, aborta inmediatamente el flujo seteando `error.set('Error de validación de seguridad (CSRF State Mismatch). Intenta iniciar sesión nuevamente.')`.
       * Llama a `POST /api/auth/google/exchange { code }`.
       * Si `res.isRegistered === true && res.session`: invoca `sessionState.setSession(res.session)` y navega inmediatamente a `/dashboard`.
       * Si `res.isRegistered === false`: almacena `onboardingToken`, `prefill` e `invitation`, carga catálogos (`GET /api/categories` y `GET /api/area-codes`) y cambia `flowStage` a `'ONBOARDING_FORM'`.
     * `submitRegistration(payload: ICompleteRegistrationRequest)`:
       * Llama a `POST /api/auth/register`.
       * Si el backend responde `409 Conflict` por colisión en `correo_afiliados` (ej. un correo afiliado ya pertenece a otro consultorio activo), expone el mensaje en la señal `error` para que el `Super_Admin` remueva el chip en conflicto sin perder los datos ya diligenciados.
       * Al recibir `{ accessToken, user, workspace }`, invoca `sessionState.setSession(res)` y ejecuta `router.navigate(['/dashboard'])`.

---

### Fase 3: Componentes Visuales MD3 en `apps/login` y `@nx-boilerplate/layouts`

1. **Vista 1 — Tarjeta de Acceso Federado (`GoogleLoginCardComponent`):**
   * Diseño limpio en Material Design 3 con identidad visual del consultorio, explicación breve de los permisos requeridos (identidad + sincronización automática con Google Calendar) y botón destacado **"Ingresar con cuenta de Gmail"**.
   * Detecta automáticamente en `ngOnInit` si la URL de retorno contiene `?code=...&state=...` (callback de Google OAuth) para disparar `exchangeGoogleCode(code, state)` mostrando un spinner de verificación y limpiando los query params de la barra de direcciones.
2. **Vista 2 — Formulario de Registro y Configuración de Consultorio (`OnboardingRegistrationComponent`):**
   * **Sección A: Datos del Profesional (Prellenados desde Google):**
     * `email`: bloqueado en modo lectura (`readonly`) dado que proviene del token verificado de Google.
     * `nombres` y `apellidos`: autocompletados con `given_name` y `family_name` de Google (editables por el usuario).
     * `cedula`: documento de identidad del profesional (`Validators.required`, numérico de 7 a 15 dígitos).
     * `indicativo` + `celular`: validado dinámicamente con el catálogo `area_codes` (si Google devolvió teléfono, se prellena).
     * `specialtyCategory`: `mat-select` alimentado por `GET /api/categories` (sincronizando `profesion`).
     * `actoAdministrativo`: campo de texto para la resolución o registro habilitante del profesional.
   * **Sección B: Configuración del Consultorio y Afiliados (Condicional según Invitación):**
     * **Caso 1 — Nuevo Consultorio (`!invitation()?.isInvited`):**
       * Input `nombre_consultorio`: Opcional. Placeholder `"Ej. Consultorio Estético Dra. Botero"` y `mat-hint`: *"Si lo dejas vacío, se asignará un código automático (ej. consultorio-001)"*.
       * Lista de `correo_afiliados` con `MatChipGrid` (`<mat-chip-grid>`): Permite escribir uno o varios correos de colaboradores/afiliados y agregarlos como chips con validación de email. Si no agrega ninguno, se asume trabajo sin dependientes.
       * El rol se asigna automáticamente como `'Super_Admin'` (campo oculto).
     * **Caso 2 — Usuario Invitado a un Consultorio (`invitation()?.isInvited === true`):**
       * Muestra insignia informativa con el nombre del consultorio al que se está uniendo (`invitation().nombre_consultorio`).
       * Muestra el selector obligatorio **`rol`** (`<mat-select formControlName="rol" required>`) con las opciones disponibles para invitados (`Medico_Afiliado`, `Recepcionista`).
   * **Sección C: Horario Laboral Base:**
     * Reutiliza `<lib-step-professional-schedule>` de `@nx-boilerplate/layouts` con valores por defecto preconfigurados (`LUNES` a `VIERNES`, `08:00` a `17:00`), de modo que el profesional pueda confirmar con un solo clic en **"Crear Cuenta e Ingresar"**.

---

### Fase 4: Integración Visual en `app-shell` y Pruebas Unitarias

1. **Actualización en [`app-shell/src/app/app.html`](file:///Users/usuario/Desktop/nx-boilerplate/app-shell/src/app/app.html) y [`app.ts`](file:///Users/usuario/Desktop/nx-boilerplate/app-shell/src/app/app.ts):**
   * Inyectar `SessionStateService`.
   * Mostrar dinámicamente en el `MatToolbar` el nombre del consultorio activo (`sessionState.currentWorkspace()?.nombre_consultorio || 'Dras Botero'`) y un chip/botón con el usuario activo o acceso a `/login`.
2. **Pruebas Unitarias (Vitest):**
   * `session-state.service.spec.ts`: Persistencia de sesión y cálculo de señales (`consultorioId`, `isAuthenticated`).
   * `auth-onboarding.service.spec.ts`: Intercambio de código OAuth (bifurcación entre usuario existente que redirige a `/dashboard` vs usuario nuevo que abre el formulario con `prefill`).
   * `onboarding-registration.component.spec.ts`:
     * Verifica que los campos `nombres`, `apellidos` y `email` se autocompleten con el payload de Google.
     * Verifica que sin invitación se oculte el campo `rol` (usando `'Super_Admin'` por defecto) y se muestren `nombre_consultorio` y `correo_afiliados`.
     * Verifica que con invitación activa (`isInvited: true`) se muestre y exija el selector `rol`.

