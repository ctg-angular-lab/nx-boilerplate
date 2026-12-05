# Guía de Configuración Externa: Google Cloud OAuth 2.0 y Google Calendar API

Este documento detalla el paso a paso requerido fuera del código del monorepo para habilitar el inicio de sesión federado con Google ("Ingresar con cuenta de Gmail") y la sincronización delegada en tiempo real con Google Calendar para cada profesional médico.

---

## 1. Costos y Cuotas (Entorno de Pruebas y Producción)

> [!NOTE]
> **¿Tiene algún costo configurar o probar esto?**
> **No.** Tanto el inicio de sesión con Google OAuth 2.0 como el consumo de la API de Google Calendar operan dentro del **nivel gratuito perpetuo (Free Tier)** de Google Cloud Platform.

* **Google Identity / OAuth 2.0:** 100% gratuito e ilimitado para autenticación de usuarios y emisión de tokens (`id_token`, `access_token`, `refresh_token`).
* **Google Calendar API:** Cuenta con una cuota gratuita de **1,000,000 de consultas diarias**, más que suficiente para entornos de desarrollo, pruebas y operación de múltiples consultorios médicos.
* **Modo de Publicación "Testing" (Pruebas):** Mientras tu aplicación esté en estado *Testing* dentro de Google Cloud Console, no necesitas pasar por el proceso de verificación formal de Google ni asociar facturación; únicamente debes registrar en la lista de *Test Users* los correos `@gmail.com` con los que realizarás las pruebas.

---

## 2. Diagrama del Flujo de Credenciales

```mermaid
sequenceDiagram
    autonumber
    participant GCP as Google Cloud Console
    participant Front as Frontend MFE Login (:4200 / :4202)
    participant GW as API Gateway (:3000)
    participant DB as MongoDB Atlas (auth-users)

    GCP-->>Front: 1. Provee GOOGLE_CLIENT_ID (Público)
    GCP-->>GW: 2. Provee GOOGLE_CLIENT_ID + GOOGLE_CLIENT_SECRET (Privado)
    Front->>GCP: 3. Redirige a consentimiento OAuth2 (con state CSRF + scopes Calendar)
    GCP-->>Front: 4. Retorna ?code=...&state=... a /login
    Front->>GW: 5. POST /api/auth/google/exchange { code }
    GW->>GCP: 6. Intercambia code por tokens (incluyendo refresh_token)
    GW->>DB: 7. Cifra refresh_token con AES-256-GCM y guarda sesión
```

---

## 3. Paso a Paso en Google Cloud Console

### Paso 1: Crear o Seleccionar un Proyecto en Google Cloud
1. Ingresa a [Google Cloud Console](https://console.cloud.google.com/).
2. Inicia sesión con tu cuenta de Google.
3. En la barra superior, haz clic en el selector de proyectos y selecciona **"Nuevo proyecto"** (por ejemplo: `consultorios-medicos-dev`).
4. Asegúrate de que el nuevo proyecto quede seleccionado en la barra superior.

---

### Paso 2: Habilitar la Google Calendar API
1. En el menú lateral izquierdo (`☰`), navega a **APIs y servicios** > **Biblioteca**.
2. En el buscador escribe: `Google Calendar API`.
3. Selecciona **Google Calendar API** en los resultados y haz clic en el botón **"Habilitar"**.

---

### Paso 3: Configurar la Pantalla de Consentimiento de OAuth (OAuth Consent Screen)
1. En el menú lateral izquierdo, ve a **APIs y servicios** > **Pantalla de consentimiento de OAuth**.
2. En **User Type** (Tipo de usuario), selecciona **Externo (External)** y haz clic en **Crear**.
3. Completa la **Información de la aplicación**:
   * **Nombre de la aplicación:** `Plataforma Médica & Consultorios`
   * **Correo electrónico de asistencia al usuario:** Selecciona tu correo de Gmail.
   * **Datos de contacto del desarrollador:** Escribe tu correo de Gmail.
4. Haz clic en **Guardar y continuar**.
5. En la sección **Permisos (Scopes)**:
   * Haz clic en **Agregar o quitar permisos**.
   * Marca los siguientes permisos en la lista:
     * `.../auth/userinfo.email` *(Ver tu dirección de correo electrónico principal)*
     * `.../auth/userinfo.profile` *(Ver tu información personal)*
     * `openid` *(Asociarte con tu información personal en Google)*
     * `https://www.googleapis.com/auth/calendar` *(Ver, editar, compartir y borrar permanentemente todos los calendarios a los que puedas acceder con Google Calendar)*
   * Haz clic en **Actualizar** abajo y luego en **Guardar y continuar**.
6. En la sección **Usuarios de prueba (Test users)**:
   * Haz clic en **+ Add Users** (Agregar usuarios).
   * Escribe los correos `@gmail.com` con los que vas a probar el registro de consultorio y el rol de médico afiliado/invitado.
   * Haz clic en **Guardar y continuar** y luego en **Volver al panel**.

> [!IMPORTANT]
> Si intentas iniciar sesión con un correo de Gmail que **no** esté en la lista de *Test Users*, Google mostrará el error `Error 403: access_denied`. Asegúrate de incluir todos tus correos de prueba allí.

---

### Paso 4: Crear las Credenciales OAuth 2.0 (Client ID y Client Secret)
1. En el menú lateral izquierdo, navega a **APIs y servicios** > **Credenciales**.
2. Haz clic en el botón superior **+ Crear credenciales** y elige **ID de cliente de OAuth**.
3. En **Tipo de aplicación**, selecciona **Aplicación web**.
4. En **Nombre**, escribe: `MFE Login Local`.
5. En **Orígenes autorizados de JavaScript** (*Authorized JavaScript origins*), haz clic en **+ Agregar URI** e ingresa:
   * `http://localhost:4200` *(Host App-Shell)*
   * `http://localhost:4202` *(Remote Login aislado)*
6. En **URIs de redireccionamiento autorizados** (*Authorized redirect URIs*), haz clic en **+ Agregar URI** e ingresa:
   * `http://localhost:4200/login`
   * `http://localhost:4202/login`
7. Haz clic en **Crear**.
8. Aparecerá un modal con tus credenciales generadas:
   * **ID de cliente** (`xxxx.apps.googleusercontent.com`)
   * **Secreto del cliente** (`GOCSPX-xxxx`)
   * Guárdalos para el siguiente paso.

---

## 4. Configuración en el Monorepo Local

### A. Variables de Entorno del Backend (`.env`)
En el archivo `.env` en la raíz del proyecto, agrega o actualiza las siguientes variables:

```env
# Credenciales de Google OAuth 2.0
GOOGLE_CLIENT_ID=tu_id_de_cliente.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=GOCSPX-tu_secreto_de_cliente
GOOGLE_REDIRECT_URI=http://localhost:4200/login

# Activar el adaptador real de Google Calendar (cambiar a true cuando quieras sincronizar con el calendario real)
USE_GOOGLE_CALENDAR=true

# Claves criptográficas para firma de JWT (HS256) y cifrado de refresh_token (AES-256-GCM)
JWT_SECRET=nx-boilerplate-dev-jwt-super-secret-key-change-in-prod
REFRESH_TOKEN_ENCRYPTION_KEY=nx-boilerplate-dev-jwt-super-secret-key-change-in-prod
```

### B. Configuración del Cliente en el Frontend
Para que el navegador redirija a la pantalla real de Google al pulsar el botón **"Ingresar con cuenta de Gmail"**, expón tu `GOOGLE_CLIENT_ID` en el `<head>` de:
* [`app-shell/src/index.html`](file:///Users/usuario/Desktop/nx-boilerplate/app-shell/src/index.html)
* [`apps/login/src/index.html`](file:///Users/usuario/Desktop/nx-boilerplate/apps/login/src/index.html)

```html
<script>
  window.GOOGLE_CLIENT_ID = 'tu_id_de_cliente.apps.googleusercontent.com';
</script>
```

---

## 5. Modo Simulado de Desarrollo (Sin Credenciales de Google)

Si deseas probar de inmediato el flujo de interfaz, la validación CSRF, la creación de consultorios (`consultorio-001`), los chips de afiliados y las transacciones ACID en MongoDB Atlas **antes** de crear las credenciales en Google Cloud:

1. Deja vacías las variables `GOOGLE_CLIENT_ID` y `GOOGLE_CLIENT_SECRET`.
2. Al hacer clic en **"Ingresar con cuenta de Gmail"**, [`AuthOnboardingService`](file:///Users/usuario/Desktop/nx-boilerplate/apps/login/src/app/services/auth-onboarding.service.ts) y [`AuthGatewayService`](file:///Users/usuario/Desktop/nx-boilerplate/services/api-gateway/src/services/auth-gateway.service.ts) activarán automáticamente el **modo de desarrollo simulado**.
3. El sistema simulará el callback OAuth con el perfil de prueba (`doctor.demo@consultorio.com` - `Dr. Alejandro Botero`), prellenará el formulario de 2 columnas y te permitirá completar el registro real en tu base de datos MongoDB Atlas.
