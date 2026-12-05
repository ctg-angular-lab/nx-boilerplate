# Plan de Implementación: Login Silencioso y Autorización Incremental (Google OAuth 2.0)

## 1. El "Por Qué" Arquitectónico (Contexto para el Desarrollador)

Actualmente, cada vez que un médico inicia sesión, si el Frontend envía `prompt=consent`, Google obliga al usuario a ver todas las pantallas de advertencia de permisos de calendario nuevamente. 

Para resolver esto como un Arquitecto Senior, dividiremos el flujo en **dos responsabilidades independientes**:

1. **Autenticación Recurrente (`prompt=select_account`):** Solo pedimos los *scopes* básicos (`openid`, `email`, `profile`). Google identifica al usuario en 1 segundo sin mostrar advertencias de permisos sensibles. Como tu backend (`procedures-domain`) ya guarda y preserva el `encryptedRefreshToken` cifrado desde el registro inicial, el sistema sigue operando el Google Calendar en segundo plano sin molestias.
2. **Autorización Incremental y Resiliencia Orientada a Eventos:** ¿Qué pasa si el médico entra a su cuenta de Google y revoca manualmente el acceso a tu app? Google devolverá un error `invalid_grant`. 
   * En lugar de que la aplicación colapse, el `scheduling-service` (que es quien intenta usar el calendario) atrapará ese error y emitirá un **Evento de Dominio (`google.token.revoked`)** por RabbitMQ.
   * El `procedures-service` escuchará ese evento y marcará silenciosamente `isCalendarLinked: false` en la colección `auth-users`.
   * Cuando el usuario inicie sesión o recargue su perfil, el Frontend leerá `isCalendarLinked === false` y le abrirá un **Modal de Re-vinculación** que, *solo en ese caso excepcional*, lanzará el flujo OAuth con `prompt=consent` y el scope de Calendar.

---

## Fase 1: Contratos y DTOs de Estado de Calendario (Shared)

**Objetivo:** Actualizar las interfaces y DTOs para que el frontend sepa en todo momento si el calendario del usuario sigue vinculado o si requiere re-autorización.

**Prompt para la IA (Copia y pega):**

> **Rol:** Eres un Arquitecto Backend Senior en NestJS.
> **Tarea:** Actualizar los contratos compartidos (`@nx-boilerplate/api-interfaces` y `@nx-boilerplate/shared-dtos`) para soportar Autorización Incremental de Google Calendar.
> **Instrucciones:**
> 1. En `@nx-boilerplate/api-interfaces` (`auth.interface.ts`), verifica que `IAuthUser` incluya la bandera booleana `isCalendarLinked: boolean`.
> 2. En `@nx-boilerplate/shared-dtos` (`auth.dto.ts`), crea el DTO `GoogleTokenRevokedEventDto` con los campos `email` (`@IsEmail()`, `@IsNotEmpty()`) y `reason` (`@IsString()`, `@IsOptional()`).
> 3. Crea también el DTO `ReauthorizeCalendarDto` con `code` (`@IsString()`, `@IsNotEmpty()`) y `redirectUri` (`@IsString()`, `@IsOptional()`), para el endpoint exclusivo de re-vinculación cuando el usuario acepte el modal.
> **Entregable:** Código TypeScript de las interfaces y los nuevos DTOs validados con `class-validator`.

---

## Fase 2: Detección de Token Revocado y Evento de Dominio (`scheduling-service`)

**Objetivo:** Hacer que `GoogleCalendarAdapter` detecte cuando Google rechaza un `refresh_token` (`invalid_grant`), degrade el servicio sin romper el agendamiento y avise por RabbitMQ.

**Prompt para la IA (Copia y pega):**

> **Rol:** Eres un Desarrollador Senior en NestJS y Sistemas Distribuidos.
> **Tarea:** Implementar la detección de tokens revocados en `libs/backend/scheduling-domain` y emitir un evento por RabbitMQ.
> **Instrucciones:**
> 1. En `GoogleCalendarAdapter` (`libs/backend/scheduling-domain`), envuelve las llamadas a la API de Google Calendar en un bloque `try/catch`.
> 2. Si el error capturado proviene de Google OAuth y contiene `'invalid_grant'` o HTTP `400/401` por token expirado/revocada, **no lances un error 500 que rompa la petición**. En su lugar, emite un evento asíncrono por RabbitMQ (`ClientProxy.emit('google.token.revoked', { email: doctorEmail, reason: 'invalid_grant' })`) hacia `procedures_queue`.
> 3. Asegúrate de que el flujo de agendamiento continúe en modo degradado (`isCalendarSynced: false`) como dicta la arquitectura del dominio.
> 4. **REGLA ESTRICTA:** Prohibido acoplar `scheduling-service` directamente con la colección `auth-users` para escritura; la actualización de estado debe ocurrir exclusivamente vía RabbitMQ.
> **Entregable:** Actualización de `GoogleCalendarAdapter` y configuración del `ClientProxy` hacia `procedures_queue` si no existe.

---

## Fase 3: Listener de Revocación y Endpoint de Re-vinculación (`procedures-service` + `API Gateway`)

**Objetivo:** Escuchar el evento de revocación para marcar `isCalendarLinked: false` y crear el endpoint dedicado para cuando el usuario decida volver a dar permiso desde el modal.

**Prompt para la IA (Copia y pega):**

> **Rol:** Eres un Desarrollador Senior en NestJS experto en microservicios RabbitMQ.
> **Tarea:** Manejar la revocación de tokens y crear el flujo de re-autorización incremental en `procedures-domain` y `api-gateway`.
> **Instrucciones:**
> 1. En `AuthMessageController` (`services/procedures-service`), crea un listener `@EventPattern('google.token.revoked')` con `@UsePipes(new ValidationPipe({ whitelist: true, transform: true }))` recibiendo `GoogleTokenRevokedEventDto`.
> 2. En `ProceduresDomainService`, implementa `markCalendarAsUnlinked(email: string)` para actualizar en `auth-users`: `{ isCalendarLinked: false, encryptedRefreshToken: null }`.
> 3. En `ProceduresDomainService`, asegúrate de que `googleExchange` retorne `isCalendarLinked` dentro del objeto `user` cuando `isRegistered: true`.
> 4. En `AuthController` (`services/api-gateway`), crea el endpoint `POST /api/auth/google/reauthorize-calendar` usando `ReauthorizeCalendarDto`. Este endpoint intercambiará el `code` con Google, extraerá el nuevo `refresh_token` y enviará el comando RPC `auth.update-calendar-token` hacia `procedures_queue` para cifrarlo con AES-256-GCM y volver a marcar `isCalendarLinked: true`.
> **Entregable:** Controladores, DTOs y métodos de dominio en `procedures-service` y `api-gateway`.

---

## Fase 4: Puente para el Frontend (`MFE Login / App Shell`)

**Objetivo:** Darle la instrucción exacta al Frontend para que cambie la URL de login inicial y construya el modal de rescate solo cuando sea necesario.

**Prompt para la IA de Frontend (Copia y pega):**

> **Rol:** Eres un Arquitecto Frontend Senior en Angular.
> **Tarea:** Actualizar el flujo de autenticación con Google OAuth 2.0 para evitar pantallas de consentimiento repetitivas y soportar Autorización Incremental.
> **Instrucciones:**
> 1. **Login Recurrente Silencioso:** En el servicio de autenticación (`AuthService`), modifica la construcción de la URL de redirección hacia Google (`accounts.google.com/o/oauth2/v2/auth`) para el inicio de sesión normal:
>    * Cambia `prompt=consent` por `prompt=select_account` (y mantén `access_type=offline`).
>    * Limita los `scope` iniciales a `openid email profile` (o mantén los actuales si el usuario ya los aprobó previamente, ya que `select_account` omitirá la pantalla de advertencia si ya existe un grant previo).
> 2. **Detección de Calendario Desvinculado:** Al recibir la respuesta de `POST /api/auth/google/exchange` (o al cargar la sesión guardada), verifica la propiedad `session.user.isCalendarLinked`.
> 3. **Modal de Re-vinculación (Autorización Incremental):** Si `isCalendarLinked === false` (y el rol del usuario es `Super_Admin` o `Medico_Afiliado`), dispara un modal informativo indicándole: *"Tu conexión con Google Calendar ha expirado o fue revocada. Vincula tu calendario nuevamente para sincronizar tus citas"*.
> 4. Al hacer clic en "Vincular Calendario" dentro del modal, redirige a Google OAuth incluyendo obligatoriamente `prompt=consent`, `access_type=offline` y el scope `https://www.googleapis.com/auth/calendar.events`, apuntando a una ruta callback (o parámetro `state=reauthorize`) que envíe el `code` al nuevo endpoint `POST /api/auth/google/reauthorize-calendar`.
> **Entregable:** Actualización del `AuthService` y lógica del modal de re-vinculación en Angular.