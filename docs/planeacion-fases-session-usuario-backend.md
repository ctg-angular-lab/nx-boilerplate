# Planeación por Fases — Sesión de Usuario, OAuth 2.0 y Multi-Tenancy por Consultorio (Backend)

> **Ficha Técnica de la Planeación Backend**  
> * **Documento Origen Analizado:** [`docs/planeacion-login.md`](./planeacion-login.md)  
> * **Alcance:** Autenticación Federada con Google OAuth 2.0 (*Token Exchange & Pre-fill Profile Flow*), gestión de usuarios y sesiones en `auth-users`, generación atómica de `consultorioId`, aislamiento multi-tenant en las 5 colecciones operativas y despacho asíncrono de invitaciones a afiliados.  
> * **Fuera de Alcance (Fase Posterior):** `AuthGuard` restrictivo en rutas de MFE y rotación/renovación periódica de `refreshToken` en segundo plano.  
> * **Documento Par Frontend:** [`planeacion-fases-session-usuario-frontend.md`](./planeacion-fases-session-usuario-frontend.md)

---

## 1. Prerrequisitos Externos (Fuera del Scope del Código de la Aplicación)

Para que el flujo de **Google OAuth 2.0 (Federated Identity Token Exchange + Acceso a Google Calendar)** y el envío de invitaciones a afiliados funcionen de extremo a extremo, debes tener listos los siguientes procesos externos antes de probar la integración:

### 1.1 Configuración en Google Cloud Console (GCP)
1. **Proyecto y Habilitación de APIs:**
   * En el proyecto de Google Cloud Console de la clínica, habilitar **Google Calendar API** y **Google People API** (opcional si deseas extraer el número de teléfono del perfil de Google además de `openid email profile`).
2. **Pantalla de Consentimiento OAuth (*OAuth Consent Screen*):**
   * Tipo de usuario: **Externo** (*External*).
   * Estado de publicación: Mientras esté en modo **"Testing"**, debes agregar manualmente los correos Gmail de prueba (el tuyo, el de los médicos y los afiliados) en la lista de **Test Users** (máximo 100 usuarios). Si un correo no está en esa lista, Google bloqueará el login con `Error 403: access_denied`.
   * **Scopes (Permisos) a registrar en la pantalla de consentimiento:**
     * `openid`
     * `https://www.googleapis.com/auth/userinfo.email`
     * `https://www.googleapis.com/auth/userinfo.profile`
     * `https://www.googleapis.com/auth/calendar` *(Scope sensible requerido para leer disponibilidad y agendar citas en el calendario del profesional)*.
3. **Credenciales de Cliente OAuth 2.0 (*OAuth 2.0 Client ID*):**
   * Crear una credencial de tipo **Aplicación Web (*Web Application*)**.
   * **Orígenes de JavaScript autorizados (*Authorized JavaScript origins*):**
     * `http://localhost:4200` (Host `app-shell`)
     * `http://localhost:4202` (Remote `login` aislado)
     * `http://localhost:3000` (`api-gateway`)
   * **URIs de redireccionamiento autorizados (*Authorized redirect URIs*):**
     * `http://localhost:4200/login` (si el frontend captura el `code` por query param y lo envía al Gateway) o `http://localhost:3000/api/auth/google/callback` (si el Gateway recibe el redirect directo).
   * Copiar los valores generados: **`GOOGLE_CLIENT_ID`** y **`GOOGLE_CLIENT_SECRET`**.

### 1.2 Proveedor SMTP / Correo Transaccional (Para Invitaciones de Afiliados)
* Para que el paso `6.1` (*envío de invitación por correo a los afiliados*) funcione realmente:
  * Generar una **Contraseña de Aplicación de Gmail (*App Password*)** de 16 caracteres en la cuenta emisora (requiere verificación en 2 pasos activa en esa cuenta Google) o contar con una API Key de **Resend / SendGrid / AWS SES**.

### 1.3 Variables Criptográficas en `.env`
Definir en el archivo `.env` de la raíz del monorepo:
```bash
# Google OAuth 2.0 (Flujo Login / Registro y Calendar)
GOOGLE_CLIENT_ID=<tu-client-id>.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=<tu-client-secret>
GOOGLE_REDIRECT_URI=http://localhost:4200/login

# Seguridad de Sesión y Cifrado de Refresh Token
JWT_SECRET=<cadena-aleatoria-segura-min-32-bytes>
JWT_EXPIRES_IN=12h
REFRESH_TOKEN_ENCRYPTION_KEY=<clave-hex-32-bytes-para-AES-256-GCM>

# RabbitMQ Cola de Autenticación / Notificaciones
RABBITMQ_AUTH_QUEUE=auth_queue
RABBITMQ_NOTIFICATION_QUEUE=notification_queue

# SMTP para envío de invitaciones a afiliados
SMTP_HOST=smtp.gmail.com
SMTP_PORT=465
SMTP_USER=<correo-emisor@gmail.com>
SMTP_PASS=<app-password-16-caracteres>
FRONTEND_URL=http://localhost:4200
```

---

## 2. Análisis Crítico y Mejoras Arquitectónicas al Flujo Propuesto

Al cotejar [`planeacion-login.md`](./planeacion-login.md) con la arquitectura actual del monorepo ([`00-api-gateway.md`](./documentacion-back/00-api-gateway.md) a [`03-procedures-doctors-service.md`](./documentacion-back/03-procedures-doctors-service.md)), se identificaron **5 mejoras clave** que blindan la seguridad y evitan fricciones operativas:

### Mejora 1: Token Temporal de Onboarding (`onboardingToken`) en el Pre-fill Flow
* **Qué decía el flujo original:** *"Google retorna el code. El Gateway obtiene los datos de perfil y el refresh_token. El MFE recibe estos datos para llenar el formulario"*.
* **En qué consiste la mejora:** Nunca enviar el `refresh_token` de Google al navegador (ni siquiera temporalmente).Cuando el Gateway intercambia el `code` con Google:
  1. Si el correo ya existe en `auth-users` con `status: 'ACTIVE'`, **no muestra el formulario de registro**: emite de inmediato el `accessToken` de sesión y entra directo al Dashboard.
  2. Si el usuario es nuevo (o invitado pendiente), el backend cifra el `refresh_token` con **AES-256-GCM** y lo empaqueta junto con el `email` verificado dentro de un **`onboardingToken` (JWT firmado con expiración de 15 min)**. Al frontend solo se le entrega `{ onboardingToken, prefill: { email, nombres, apellidos, avatarUrl }, invitationContext }`.
* **Cómo afecta positivamente al workflow:**
  * Los usuarios que ya se registraron antes entran en **1 solo clic** con Google sin volver a llenar formularios.
  * El `refresh_token` de Google jamás viaja en claro al navegador y el usuario no puede adulterar el `email` autenticado por Google al enviar el formulario.

### Mejora 2: Doble Persistencia Cohesiva (`auth-users` + `profesionalesActivos`)
* **Qué decía el flujo original:** Paso `3.2` pide los datos de `profesionalesActivos`, y el paso `3.3` propone guardar el usuario en `auth-users` separando roles/permisos.
* **En qué consiste la mejora:** Cuando el usuario que se registra es un profesional de salud (`Super_Admin` dueño del consultorio o `Medico_Afiliado`), al presionar *"Crear Cuenta / Ingresar"*, el backend debe:
  1. Crear su cuenta de sesión y permisos en **`auth-users`** (con su `consultorioId`, `rol` y `encryptedRefreshToken`).
  2. Crear/sincronizar atómicamente su perfil clínico operativo en **`profesionalesActivos`** con el mismo `consultorioId`.
* **Cómo afecta positivamente al workflow:** Cuando el backend redirige al usuario recién registrado al **Dashboard** (Paso 6), ¡el médico ya existe en `profesionalesActivos`! Su calendario en cascada y sus métricas cargan de inmediato con su nombre y su Google Calendar enlazado, sin obligarlo a ir después al módulo `lista-profesionales` a crearse a sí mismo.

### Mejora 3: Generación Atómica de `consultorioId` vs `nombre_consultorio`
* **Qué decía el flujo original:** *"nombre_consultorio: si el usuario no agrega un nombre por defecto tendrá un nombre con contador, ej: consultorio-001, consultorio-002"*.
* **En qué consiste la mejora:** Reutilizar el patrón de secuencias atómicas de la colección `counters` (`findOneAndUpdate` con `$inc: { seq: 1 }`) para generar **siempre** el identificador técnico `consultorioId` con formato canónico `consultorio-001`, `consultorio-002`, etc. Si el usuario no escribe un `nombre_consultorio`, este toma el valor `"consultorio-001"`; si escribe `"Clínica Botero"`, `nombre_consultorio` guarda `"Clínica Botero"` mientras `consultorioId` conserva `"consultorio-001"`.
* **Cómo afecta positivamente al workflow:** Evita que nombres con tildes, espacios o duplicados rompan las relaciones entre colecciones y garantiza que el contador nunca tenga colisiones por concurrencia.

### Mejora 4: Pre-creación de Afiliados en Estado `INVITED`
* **Qué decía el flujo original:** *"rol (select - requerido) solo si entra al registro de sesión como invitado... A los correos que el usuario registró como afiliados les llega invitación"*.
* **En qué consiste la mejora:** Al registrar el consultorio, por cada correo en `correo_afiliados`, el backend inserta un registro preliminar en `auth-users` con `status: 'INVITED'`, `consultorioId: 'consultorio-001'` y `nombre_consultorio`.
* **Cómo afecta positivamente al workflow:** Cuando el afiliado abre la aplicación y hace clic en *"Ingresar con cuenta de Gmail"*, el backend reconoce instantáneamente su correo en `auth-users` con `status: 'INVITED'`. Así sabe con 100% de certeza que es un **invitado**, oculta los campos de consultorio/afiliados en el frontend y habilita el selector obligatorio de `rol` vinculándolo al `consultorioId` correcto.

### Mejora 5: Índices Compuestos por `consultorioId` en las 5 Colecciones Operativas
* **Qué ocurre hoy en el monorepo:** En `patients` (`cedula`), `profesionalesActivos` (`cedula`) y `procedures` (`idProcedimiento`), los índices en Mongoose son `{ unique: true }` a nivel global de toda la base de datos.
* **En qué consiste la mejora:** Transformar esos índices únicos globales en **índices compuestos por consultorio**:
  * `{ consultorioId: 1, cedula: 1 }` (`unique: true`) en `patients` y `profesionalesActivos`.
  * `{ consultorioId: 1, idProcedimiento: 1 }` (`unique: true`) en `procedures`.
  * `{ consultorioId: 1, seqName: 1 }` en `counters` (para que cada consultorio tenga su propio `PROC-001`).
* **Cómo afecta positivamente al workflow:** Permite que dos consultorios distintos puedan atender al mismo paciente (misma cédula) o tener su propio procedimiento `PROC-001` sin que MongoDB rechace el guardado con error `E11000 duplicate key`.

### Mejora 6: Protección contra OAuth Login CSRF mediante parámetro `state`
* **Riesgo Mitigado:** Iniciar Google OAuth sin el parámetro `state` expone a ataques de *OAuth Login CSRF* (vincular la sesión de la víctima a la cuenta de Google de un atacante).
* **En qué consiste la mejora:** Generar un identificador criptográfico `state = crypto.randomUUID()` en `sessionStorage` antes de redirigir a Google, incluirlo en la URL de autorización y verificar la coincidencia exacta `state === sessionStorage.getItem('oauth_state')` al recibir el callback antes de invocar `POST /api/auth/google/exchange`.

### Mejora 7: Transacción ACID de Doble Escritura (`auth-users` + `profesionalesActivos`)
* **Riesgo Mitigado:** Si la inserción en `auth-users` tiene éxito pero la creación en `profesionalesActivos` falla, el usuario quedaría en un estado huérfano (con sesión activa pero sin perfil médico en su consultorio).
* **En qué consiste la mejora:** Reutilizando el patrón transaccional ya implementado en [`procedures-domain.service.ts`](file:///Users/usuario/Desktop/nx-boilerplate/libs/backend/procedures-domain/src/lib/services/procedures-domain.service.ts#L276-L315) (`@InjectConnection() private readonly connection: Connection`), envolver la creación del usuario `ACTIVE` en `auth-users`, la pre-creación de invitados `INVITED` y la inserción del perfil en `profesionalesActivos` dentro de una única **`ClientSession` con transacción ACID de MongoDB Atlas** (`session.withTransaction(...)`). Si cualquiera de las escrituras falla, se hace `abortTransaction()` completo.

### Mejora 8: Política Anti-Colisión en Invitaciones de `correo_afiliados`
* **Riesgo Mitigado:** Un `upsert` ciego al invitar correos afiliados permitiría que el `Super_Admin` de la *"Clínica A"* sobrescriba accidentalmente el `consultorioId` de un médico que ya está registrado y activo en la *"Clínica B"*.
* **En qué consiste la mejora:** Antes de ejecutar la transacción de registro, consultar en lote (`{ email: { $in: dto.correo_afiliados } }`) en `auth-users`:
  * Si algún correo ya existe con `status === 'ACTIVE'` o está reservado en modo `INVITED` por otro `consultorioId` distinto, lanzar `RpcException` (`409 Conflict`) detallando los correos en conflicto: *"El correo X ya pertenece a otro consultorio activo"*.
  * Solo permitir la pre-creación `INVITED` si el correo no existe en `auth-users` o si ya estaba en estado `INVITED` para el mismo `consultorioId` (re-envío de invitación).

### Mejora 9: Preservación Segura del `encryptedRefreshToken` en Logins Posteriores
* **Riesgo Mitigado:** En inicios de sesión subsecuentes donde Google no retorne un nuevo `refresh_token` (`tokens.refresh_token === undefined`), una actualización directa sobrescribiría el token cifrado previo con `undefined` o `null`, rompiendo la sincronización con Google Calendar.
* **En qué consiste la mejora:** Aplicar actualización condicional estricta en el login de usuarios existentes:
  ```typescript
  if (tokens.refresh_token) {
    updatePayload.encryptedRefreshToken = this.tokenCrypto.encrypt(tokens.refresh_token);
    updatePayload.isCalendarLinked = true;
  }
  ```
  Si Google no envía un nuevo `refresh_token`, se preserva intacto el `encryptedRefreshToken` ya almacenado en `auth-users`.

---

## 3. Diagrama de Arquitectura End-to-End (Backend)

```mermaid
sequenceDiagram
    autonumber
    actor User as Usuario (Médico / Afiliado)
    participant MFE as MFE Login (:4202 / :4200)
    participant GW as API Gateway (:3000)
    participant Google as Google OAuth2 & People API
    participant RMQ as RabbitMQ
    participant AuthDom as Auth & Workspace Domain
    participant ProcDom as Procedures Domain (profesionalesActivos)
    participant Notif as Notification Worker (SMTP)

    User->>MFE: Clic en "Ingresar con cuenta de Gmail"
    MFE->>MFE: Genera `state = crypto.randomUUID()` en sessionStorage
    MFE->>Google: Redirección OAuth2 (scopes, state, access_type=offline, prompt=consent)
    Google-->>MFE: Retorna authorization `code` + `state`
    MFE->>MFE: Valida `state === sessionStorage.getItem('oauth_state')`
    MFE->>GW: POST /api/auth/google/exchange { code }
    GW->>Google: oauth2Client.getToken(code) + getTokenInfo / userinfo
    Google-->>GW: { email, given_name, family_name, picture, refresh_token? }
    GW->>RMQ: send('auth.google-exchange', profile + refreshToken)
    RMQ->>AuthDom: Verifica si email existe en `auth-users`

    alt Usuario ya existe con status === 'ACTIVE'
        AuthDom->>AuthDom: Si viene `refresh_token`, actualiza `encryptedRefreshToken` (si no, preserva el actual)
        AuthDom-->>GW: Usuario activo + consultorioId + rol
        GW-->>MFE: 200 OK { isRegistered: true, accessToken, user, workspace }
        MFE->>MFE: Guarda sesión y redirige directo a /dashboard
    else Usuario Nuevo o Invitado (status === 'INVITED')
        AuthDom-->>GW: Cifra refreshToken (AES-256) y detecta si es INVITED
        GW-->>MFE: 200 OK { isRegistered: false, onboardingToken, prefill, invitationContext }
        MFE->>User: Muestra Formulario Prellenado (con/sin campos de consultorio según invitación)
        User->>MFE: Completa datos (cédula, especialidad, horario, consultorio, afiliados) y pulsa "Ingresar"
        MFE->>GW: POST /api/auth/register { onboardingToken, ...formData }
        GW->>RMQ: send('auth.complete-registration', payload)
        RMQ->>AuthDom: 1. Valida que ningún `correo_afiliados` pertenezca ya a otro consultorio (409 si colisiona)
        AuthDom->>AuthDom: 2. Inicia Transacción ACID MongoDB (`session.withTransaction`)
        AuthDom->>AuthDom: 3. Genera consultorioId (consultorio-001) + Guarda usuario ACTIVE + Pre-crea afiliados INVITED
        AuthDom->>ProcDom: 4. Crea perfil en `profesionalesActivos` dentro de la misma `session` transaccional
        AuthDom->>AuthDom: 5. Commit Transaction
        AuthDom->>RMQ: 6. emit('auth.affiliates-invited', { consultorioId, correos })
        RMQ-->>Notif: Envía emails de invitación en 2do plano
        AuthDom-->>GW: { user, workspace }
        GW-->>MFE: 201 Created { accessToken, user, workspace }
        MFE->>MFE: Almacena sesión y redirige a /dashboard
    end
```

---

## 4. Planificación de Implementación Backend por Fases

### Fase 1: Contratos Compartidos (`@nx-boilerplate/api-interfaces`) y DTOs (`@nx-boilerplate/shared-dtos`)

1. **Crear `libs/shared/api-interfaces/src/lib/auth.interface.ts`:**
   * `UserRole`: `'Super_Admin' | 'Medico_Afiliado' | 'Recepcionista'`.
   * `UserAccountStatus`: `'INVITED' | 'ACTIVE' | 'INACTIVE'`.
   * `IAuthUser`:
     ```typescript
     export interface IAuthUser {
       email: string;
       cedula?: string;
       nombre_completo: string;
       nombres: string;
       apellidos: string;
       celular?: string;
       avatarUrl?: string;
       consultorioId: string;
       nombre_consultorio: string;
       rol: UserRole;
       customPermissions: string[];
       isCalendarLinked: boolean;
       status: UserAccountStatus;
       createdAt?: string;
       updatedAt?: string;
     }
     ```
   * `IGooglePreFillResponse`:
     ```typescript
     export interface IGooglePreFillResponse {
       isRegistered: boolean;
       /** Presente cuando isRegistered === true (login directo) */
       session?: IAuthSessionResponse;
       /** Presente cuando isRegistered === false (requiere formulario de registro) */
       onboardingToken?: string;
       prefill?: {
         email: string;
         nombres: string;
         apellidos: string;
         celular?: string;
         avatarUrl?: string;
       };
       invitation?: {
         isInvited: boolean;
         consultorioId?: string;
         nombre_consultorio?: string;
         invitedByEmail?: string;
       };
     }
     ```
   * `IAuthSessionResponse`: `{ accessToken: string; user: IAuthUser; workspace: { consultorioId: string; nombre_consultorio: string } }`.
2. **Extender Contratos Operativos con `consultorioId`:**
   * Agregar `consultorioId?: string;` en `IActiveProfessional`, `IProcedure`, `IPatientHistory`, `ICitaMedica` (`clinical-record.interface.ts`) e `IAppointment`.
3. **Crear `libs/shared/dtos/src/lib/auth.dto.ts`:**
   * `GoogleExchangeCodeDto`: `{ @IsString() @IsNotEmpty() code!: string; }`.
   * `CompleteRegistrationDto`:
     * `@IsString() @IsNotEmpty() onboardingToken!: string;`
     * Datos de profesional (`cedula`, `nombres`, `apellidos`, `celular`, `profesion`, `specialtyCategory`, `actoAdministrativo`, `horarioTrabajo`).
     * `@IsOptional() @IsString() nombre_consultorio?: string;`
     * `@IsOptional() @IsArray() @IsEmail({}, { each: true }) correo_afiliados?: string[];`
     * `@IsOptional() @IsEnum(['Super_Admin', 'Medico_Afiliado', 'Recepcionista']) rol?: UserRole;`

---

### Fase 2: Persistencia de `auth-users`, Cifrado de Tokens y Secuencia `consultorio-XXX`

1. **Esquema `AuthUser` (`collection: 'auth-users'`):**
   * Ubicación sugerida: Nueva librería de dominio `libs/backend/auth-domain` (o integrada en `procedures-domain` si se desea mantener 3 microservicios en desarrollo local sin añadir un 4to proceso Node).
   * Propiedades del esquema:
     * `email`: `@Prop({ required: true, unique: true, lowercase: true, trim: true, index: true })`
     * `cedula`: `@Prop({ trim: true, index: true })`
     * `nombre_completo`, `nombres`, `apellidos`, `celular`, `avatarUrl`
     * `consultorioId`: `@Prop({ required: true, index: true })`
     * `nombre_consultorio`: `@Prop({ required: true, trim: true })`
     * `rol`: `@Prop({ required: true, enum: ['Super_Admin', 'Medico_Afiliado', 'Recepcionista'], default: 'Super_Admin' })`
     * `customPermissions`: `@Prop({ type: [String], default: [] })`
     * `isCalendarLinked`: `@Prop({ default: false })`
     * `encryptedRefreshToken`: `@Prop({ type: String, select: false })` *(Oculto en proyecciones por defecto por seguridad)*.
     * `status`: `@Prop({ required: true, enum: ['INVITED', 'ACTIVE', 'INACTIVE'], default: 'ACTIVE' })`
2. **Utilidad Criptográfica (`TokenEncryptionUtil`):**
   * Usa el módulo nativo `node:crypto` con algoritmo `aes-256-gcm` e IV aleatorio de 12 bytes para cifrar el `refresh_token` de Google antes de guardarlo en `encryptedRefreshToken`, y descifrarlo únicamente cuando `scheduling-service` necesite agendar o leer eventos del Google Calendar del profesional.
3. **Generador de Secuencia `consultorioId`:**
   * Método `getNextConsultorioId()` apoyado en la colección `counters` (`_id: 'consultorio'`), formateando el número secuencial con padding de 2 o 3 dígitos: `consultorio-001`, `consultorio-002`, etc.

---

### Fase 3: Endpoints en API Gateway (`/api/auth`) y Orquestación de Registro

1. **Controlador HTTP [`AuthController`](file:///Users/usuario/Desktop/nx-boilerplate/services/api-gateway/src) (`/api/auth`):**
   * `POST /api/auth/google/exchange`:
     * Recibe `{ code }` desde el MFE Login (una vez el frontend verificó el `state` CSRF).
     * Utiliza `google.auth.OAuth2(CLIENT_ID, CLIENT_SECRET, REDIRECT_URI)` para ejecutar `getToken(code)`.
     * Extrae `id_token` / `userinfo` (`email`, `given_name`, `family_name`, `picture`) y `tokens.refresh_token`.
     * Consulta por RabbitMQ si el usuario ya está registrado en `auth-users`:
       * Si está `ACTIVE`:
         * **Preservación de Refresh Token:** Solo si `tokens.refresh_token` viene definido, actualiza `{ encryptedRefreshToken: encrypt(tokens.refresh_token), isCalendarLinked: true }`. Si es `undefined`, preserva intacto el token cifrado existente en BD.
         * Firma el `accessToken` JWT con payload `{ sub: user.email, cedula: user.cedula, consultorioId: user.consultorioId, rol: user.rol }` y retorna `{ isRegistered: true, session }`.
       * Si no existe o está `INVITED`: firma el `onboardingToken` (15 min) y retorna `{ isRegistered: false, onboardingToken, prefill, invitation }`.
   * `POST /api/auth/register`:
     * Valida el `onboardingToken` y el `CompleteRegistrationDto`.
     * **Validación Anti-Colisión de `correo_afiliados`:** Si se enviaron correos afiliados, consulta `auth-users` con `{ email: { $in: normalizedEmails } }`. Si alguno ya tiene `status === 'ACTIVE'` o está `INVITED` en un `consultorioId` diferente, lanza `RpcException({ status: 'error', code: 409, message: 'El correo X ya pertenece a otro consultorio' })`.
     * **Transacción ACID de Doble Escritura (`session.withTransaction`):**
       * Inicia una `ClientSession` de Mongoose (`await this.connection.startSession()`).
       * Si el usuario no era invitado (`!invitation.isInvited`):
         * Genera `consultorioId` (`consultorio-001`).
         * Define `nombre_consultorio = dto.nombre_consultorio?.trim() || consultorioId`.
         * Asigna `rol = 'Super_Admin'`.
       * Si el usuario sí era invitado (`invitation.isInvited`):
         * Usa el `consultorioId` y `nombre_consultorio` de la invitación y asigna el `rol` elegido en el formulario.
       * Persiste el usuario en `auth-users` (`{ session }`) con `status: 'ACTIVE'` e `isCalendarLinked: !!encryptedRefreshToken`.
       * Si el rol es clínico (`Super_Admin` o `Medico_Afiliado`), crea simultáneamente su perfil en `profesionalesActivos` (`{ session }`) con el mismo `consultorioId`.
       * Pre-crea los documentos `status: 'INVITED'` en `auth-users` (`{ session }`) para los `correo_afiliados` válidos.
       * Hace `commitTransaction()` (si ocurre cualquier fallo en cualquiera de las colecciones, ejecuta `abortTransaction()` dejando la base de datos limpia).
     * Una vez confirmada la transacción, emite el evento asíncrono `@EventPattern('auth.affiliates-invited')` para el envío de correos de invitación.
     * Retorna HTTP `201` con `{ accessToken, user, workspace }`.

---

### Fase 4: Enlace Multi-Tenant (`consultorioId`) en las Colecciones del Ecosistema

Siguiendo la regla definida en el punto `3.4` de [`planeacion-login.md`](./planeacion-login.md):

| Colección MongoDB | Alcance | Acción en Schema e Índices |
|---|---|---|
| `appointments` | **Por Consultorio** (`consultorioId`) | Agregar `@Prop({ required: true, index: true }) consultorioId: string`. Filtrar consultas de agenda y CRM diario por `consultorioId`. |
| `patients` | **Por Consultorio** (`consultorioId`) | Agregar `consultorioId`. Cambiar índice único de `{ cedula: 1 }` a compuesto `{ consultorioId: 1, cedula: 1 }`. |
| `profesionalesActivos` | **Por Consultorio** (`consultorioId`) | Agregar `consultorioId`. Cambiar índice único de `{ cedula: 1 }` a compuesto `{ consultorioId: 1, cedula: 1 }`. |
| `procedimientosMedicos` (`procedures`) | **Por Consultorio** (`consultorioId`) | Agregar `consultorioId`. Cambiar índice único de `{ idProcedimiento: 1 }` a compuesto `{ consultorioId: 1, idProcedimiento: 1 }`. Sembrar catálogo base para el nuevo consultorio al crearlo. |
| `historialMedico` | **Por Consultorio** (`consultorioId`) | Agregar `@Prop({ required: true, index: true }) consultorioId: string`. |
| `auth-users` | **Transversal** | Índice único global por `email`. Contiene la llave `consultorioId` a la que pertenece el usuario. |
| `categoriaMedica` | **Transversal** | Sin cambios; compartida entre todos los consultorios. |
| `codigosArea` (`area_codes`) | **Transversal** | Sin cambios; compartida entre todos los consultorios. |

#### Extracción Transparente de `consultorioId` en el API Gateway:
* Crear un decorador/extractor ligero `@CurrentConsultorio()` (o middleware de decodificación de header `Authorization: Bearer <token>`) en `services/api-gateway` que lea el `consultorioId` del JWT activo y lo inyecte en los mensajes RPC enviados a `patients_queue`, `scheduling_queue` y `procedures_queue` (con fallback a `'consultorio-default'` mientras existan datos de prueba previos).

---

### Fase 5: Integración del `encryptedRefreshToken` con Google Calendar Adapter

* En [`google-calendar.adapter.ts`](file:///Users/usuario/Desktop/nx-boilerplate/libs/backend/scheduling-domain/src/lib/adapters/google-calendar.adapter.ts):
  * Al consultar disponibilidad o crear una cita para un `doctorEmail`, verificar si dicho correo cuenta con `isCalendarLinked: true` y `encryptedRefreshToken` en `auth-users`.
  * Si lo tiene, instanciar un cliente `google.auth.OAuth2(CLIENT_ID, CLIENT_SECRET)` con `setCredentials({ refresh_token: decryptedToken })` para operar directamente sobre el calendario del doctor con los permisos que él mismo otorgó en el login.
  * Si no lo tiene (datos semilla de desarrollo), mantener el fallback actual por Service Account o `MockCalendarAdapter`.

