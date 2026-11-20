# App Shell — Host MFE y Nexo Central de Arquitectura Frontend

> **Ficha Técnica del Módulo**  
> * **Ubicación en Monorepo:** `app-shell`  
> * **Tipo de Módulo:** Host Microfrontend Angular 21+ (Dynamic Module Federation Host, Standalone + Zoneless)  
> * **Tags Nx (`project.json`):** `["scope:frontend", "type:app"]`  
> * **Puerto Dev Local:** `4200` (`http://localhost:4200`)  
> * **Remotes Federados Activos:** `agendador-citas` (:4201), `Login` (:4202), `lista-profesionales` (:4203), `procedimientos-medicos` (:4204), `historial-pacientes` (:4205)  
> * **Rol Documental:** **Documento Nexo Central** del Frontend. Conecta el contenedor principal con todos los Microfrontends remotos y las librerías compartidas.

---

## 1. Mapa de Navegación de la Documentación Frontend

El ecosistema Frontend está compuesto por el Host (`app-shell`), los Microfrontends remotos en `apps/*` y las librerías transversales en `libs/shared/*`:

| Documento | Módulo / Ubicación | Puerto | Ruta en Host | Estado y Responsabilidad |
|---|---|---|---|---|
| **[`app-shell.md`](./app-shell.md)** *(Actual)* | `app-shell` | `4200` | `/` | **Host & Nexo Central:** Layout global, Sidenav, Theming MD3, `HttpClient` con `sessionTokenInterceptor` y `loaderInterceptor`, sesión de usuario y carga dinámica de remotes vía manifest. |
| **[`login.md`](./login.md)** | `apps/login` | `4202` | `/login` | **Activo:** Inicio de sesión con Google OAuth 2.0 (protección CSRF con `state`) y onboarding de consultorio nuevo o usuario invitado. |
| **[`agendador-citas.md`](./agendador-citas.md)** | `apps/agendador-citas` | `4201` | `/agendador-citas` | **Activo:** Stepper de agendamiento (3 pasos), Calendario semanal dinámico y CRM diario de confirmación de citas. |
| **[`lista-profesionales.md`](./lista-profesionales.md)** | `apps/lista-profesionales` | `4203` | `/profesionales` | **Activo:** Gestión CRUD de especialistas (Tab Host, tabla Activos/Inactivos, `AsideModal` de detalle y Stepper de 4 pasos para alta/edición). |
| **[`procedimientos-medicos.md`](./procedimientos-medicos.md)** | `apps/procedimientos-medicos` | `4204` | `/procedimientos-medicos` | **Activo:** Gestión CRUD de procedimientos y laboratorios (Tab Host, auto-recuperación de inactivos, bloqueo de baja si tiene médicos asignados). |
| **[`dashboard.md`](./dashboard.md)** | `apps/dashboard` | `4206` | `/dashboard` | **Activo:** Tablero de mando ejecutivo, métricas operativas, próximos espacios disponibles con navegación a citas y calendario diario en cascada. |
| **[`homologacion-navegacion.md`](./homologacion-navegacion.md)** | `libs/shared/layouts` & `apps/*` | *Transversal* | *N/A* | **Estándar Implementado:** Patrón canónico de navegación por pestañas (`lib-tabs-collection`), tablas (`lib-data-table`), modales y steppers. |
| **[`historial-pacientes.md`](./historial-pacientes.md)** | `apps/historial-pacientes` | `4205` | `/historial-pacientes` | **Activo:** Directorio de pacientes, ficha demográfica de 20 campos (Resolución 1995 de 1999), expediente clínico y modales laterales (`AsideModal`) de lectura y diligenciamiento médico. |

> **Conexión con la Documentación Backend:**  
> Todos los Microfrontends se comunican exclusivamente con el API Gateway (`:3000/api`). Consulta el nexo de backend en [`docs/documentacion-back/00-api-gateway.md`](../documentacion-back/00-api-gateway.md).

---

## 2. Propósito y Alcance del `app-shell`

El **`app-shell`** es la aplicación anfitriona (Host) y punto de entrada único para el usuario final:

1. **Contenedor Estructural de Layout:** Centraliza la barra superior (`MatToolbar`), el menú de navegación lateral retráctil (`MatSidenav`) con auto-cierre reactivo al cambiar de ruta (`NavigationEnd`) y el área de trabajo principal (`<router-outlet>`).
2. **Gobernanza de Estilos y Theming MD3:** Inyecta globalmente los Design Tokens (`--sys-color-*`), tipografías e iconos nativos (`material-symbols-outlined`) de `@nx-boilerplate/theme`, junto con los fondos ambientales animados (*Ambient Glow Orbs*).
3. **Federación Dinámica en Runtime (`Runtime Manifest Federation`):** Descubre y registra los microfrontends en tiempo de ejecución leyendo `public/module-federation.manifest.json` mediante `registerRemotes()`, evitando acoplamiento estático y conflictos de puertos.
4. **Proveedor Global de Infraestructura (`app.config.ts`):** Como los archivos `app.config.ts` de los remotes no se ejecutan cuando son cargados dentro del Host, el `app-shell` provee globalmente `provideZonelessChangeDetection()` y `provideHttpClient(withInterceptors([sessionTokenInterceptor, loaderInterceptor]))`.
5. **Sesión de Usuario y Consultorio Activo:** Consume `SessionStateService` (`@nx-boilerplate/data-access`) para mostrar en el menú lateral el nombre del consultorio activo (`currentWorkspace()?.nombre_consultorio`, con `'Dras Botero'` como valor por defecto), y en la barra superior el chip del consultorio (`consultorioId`), el nombre del profesional y el botón **Cerrar sesión** (`logout()`), o el botón **Iniciar Sesión** hacia `/login` si no hay sesión. El `sessionTokenInterceptor` adjunta automáticamente `Authorization: Bearer` y `X-Consultorio-Id` a cada petición.

---

## 3. Diagrama de Arquitectura y Federación en Runtime

```mermaid
graph TD
    subgraph Browser ["Navegador Web (Host :4200)"]
        Main["main.ts\nfetch('/module-federation.manifest.json')\n-> registerRemotes()"] --> Bootstrap["bootstrap.ts"]
        Bootstrap --> Config["app.config.ts\nZoneless + Router + HttpClient(sessionTokenInterceptor, loaderInterceptor)"]
        Config --> ShellApp["App Component (app.ts / app.html)"]
    end

    subgraph ShellLayout ["Layout Global MD3"]
        ShellApp --> Topbar["MatToolbar: Consultorio activo, usuario y Login/Logout"]
        ShellApp --> Sidenav["MatSidenav: mfeRoutes() + Cierre en NavigationEnd"]
        ShellApp --> Workspace["Workspace: <router-outlet>"]
    end

    subgraph Remotes ["Microfrontends Federados (loadRemote)"]
        R_DB["dashboard (:4206)\n/dashboard"]
        R_AG["agendador-citas (:4201)\n/agendador-citas"]
        R_LP["lista-profesionales (:4203)\n/profesionales"]
        R_PM["procedimientos-medicos (:4204)\n/procedimientos-medicos"]
        R_HP["historial-pacientes (:4205)\n/historial-pacientes"]
        R_LG["Login (:4202)\n/login"]
    end

    Workspace --> R_DB & R_AG & R_LP & R_PM & R_HP & R_LG

    subgraph SharedLibs ["Librerías Compartidas (libs/shared/*)"]
        L_LAY["@nx-boilerplate/layouts\n(Tabs, DataTable, AsideModal, ConfirmationModal, Steps)"]
        L_THM["@nx-boilerplate/theme\n(Tokens MD3, Tipografía, Módulos SCSS)"]
        L_DA["@nx-boilerplate/data-access\n(ApiClientService, SessionStateService, sessionTokenInterceptor, loaderInterceptor, LoaderStateService)"]
        L_INT["@nx-boilerplate/api-interfaces\n(Contratos TypeScript Puros)"]
        L_UTL["@nx-boilerplate/utils\n(calculateAgeFromBirthDate, getNextWorkingDays)"]
    end

    R_AG & R_LP & R_PM & R_HP --> L_LAY & L_THM & L_DA & L_INT & L_UTL
```

---

## 4. Configuración Real de Module Federation y Enrutamiento

### 4.1 Manifiesto Dinámico (`app-shell/public/module-federation.manifest.json`)
Archivo leído en el arranque (`main.ts`) para registrar las URLs de cada remote sin recompilar el Host:

```json
{
  "agendador-citas": "http://localhost:4201/mf-manifest.json",
  "Login": "http://localhost:4202/mf-manifest.json",
  "lista-profesionales": "http://localhost:4203/mf-manifest.json",
  "procedimientos-medicos": "http://localhost:4204/mf-manifest.json",
  "historial-pacientes": "http://localhost:4205/mf-manifest.json",
  "dashboard": "http://localhost:4206/mf-manifest.json"
}
```

### 4.2 Singletons Compartidos (`app-shell/module-federation.config.ts`)
Para evitar errores de hidratación y duplicación de proveedores de Angular Material (`NG0912`), el Host comparte como singletons las librerías de UI y deja vacío el arreglo estático de `remotes`:

```typescript
import { ModuleFederationConfig, sharePackages } from '@nx/module-federation';

const config: ModuleFederationConfig = {
  name: 'app-shell',
  // Los remotes se registran dinámicamente en runtime vía main.ts -> registerRemotes()
  additionalShared: Object.entries(
    sharePackages(['@angular/animations', '@angular/cdk', '@angular/material'])
  ),
};

export default config;
```

### 4.3 Tabla de Rutas Federadas ([`app-shell/src/app/app.routes.ts`](file:///Users/usuario/Desktop/nx-boilerplate/app-shell/src/app/app.routes.ts))

| Path en Host | Acción / Redirección | Remote Resuelto (`loadRemote`) |
|---|---|---|
| `''` | `redirectTo: 'dashboard'` | — |
| `'agendador-citas'` | Carga perezosa | `agendador-citas/Routes` (`remoteRoutes`) |
| `'dashboard'` | Carga perezosa | `dashboard/Routes` (`remoteRoutes`) |
| `'Dashboard'` | `redirectTo: 'dashboard'` | — |
| `'login'` / `'Login'` | Carga perezosa | `Login/Routes` (`remoteRoutes`) |
| `'profesionales'` | Carga perezosa | `lista-profesionales/Routes` (`remoteRoutes`) |
| `'lista-profesionales'` | `redirectTo: 'profesionales'` | — |
| `'procedimientos-medicos'` | Carga perezosa | `procedimientos-medicos/Routes` (`remoteRoutes`) |
| `'historial-pacientes'` | Carga perezosa | `historial-pacientes/Routes` (`remoteRoutes`) |
| `'mfe-pacientes'` | `redirectTo: 'historial-pacientes'` | — |

### 4.4 Estado Reactivo del Menú Lateral y Sesión ([`app-shell/src/app/app.ts`](file:///Users/usuario/Desktop/nx-boilerplate/app-shell/src/app/app.ts))
El componente raíz `App` gestiona el menú lateral mediante Signals, cierra automáticamente el cajón de navegación tras cada transición exitosa del router y expone el estado de sesión del usuario:

```typescript
readonly isSidenavOpen = signal<boolean>(false);

readonly currentUser = this.sessionState.currentUser;
readonly currentWorkspace = this.sessionState.currentWorkspace;
readonly isAuthenticated = this.sessionState.isAuthenticated;

readonly mfeRoutes = signal<MfeRoute[]>([
  { path: '/dashboard', label: 'Dashboard', icon: 'dashboard' },
  { path: '/agendador-citas', label: 'Agendar Cita', icon: 'calendar_add_on' },
  { path: '/profesionales', label: 'Profesionales', icon: 'badge' },
  { path: '/procedimientos-medicos', label: 'Procedimientos Médicos', icon: 'medical_services' },
  { path: '/historial-pacientes', label: 'Historial de Pacientes', icon: 'clinical_notes' },
]);

logout(): void {
  this.sessionState.clearSession();
  this.router.navigate(['/login']);
}
```

### 4.5 Sesión de Usuario Compartida (`SessionStateService`, `sessionTokenInterceptor` y `CalendarLinkService`)
* **[`session-state.service.ts`](file:///Users/usuario/Desktop/nx-boilerplate/libs/shared/data-access/src/lib/services/session-state.service.ts):** Almacén reactivo con Signals de la sesión activa, persistido en `localStorage` bajo la clave `nx_clinic_session`. Expone `session`, `currentUser`, `currentWorkspace`, `consultorioId`, `nombreConsultorio`, `accessToken`, `isAuthenticated`, `userRole`, `isSuperAdmin` y la señal computada `needsCalendarRelink`.
* **Detección y Re-vinculación Incremental de Google Calendar:**
  * Al iniciar sesión o volver a la pestaña (`visibilitychange`), `CalendarLinkService.refreshSession()` consulta `GET /api/auth/session` para actualizar en segundo plano `isCalendarLinked` si el token fue revocado en Google.
  * Si `needsCalendarRelink()` es `true` (médico con calendario desvinculado), el Shell dispara un modal (`ConfirmationModalComponent`) invitándolo a re-vincular su calendario. Si elige "Más tarde", se almacena en `sessionStorage` para no interrumpirlo repetitivamente y se muestra un chip persistente en la barra superior: **"Calendario desvinculado"**.
  * Al presionar "Vincular", `CalendarLinkService.startRelink()` inicia el flujo OAuth incremental con `prompt=consent` y `scope=calendar.events` manteniendo la sesión activa.
* **[`session-token.interceptor.ts`](file:///Users/usuario/Desktop/nx-boilerplate/libs/shared/data-access/src/lib/interceptors/session-token.interceptor.ts):** Interceptor funcional que, si existe sesión, agrega `Authorization: Bearer <accessToken>` y `X-Consultorio-Id: <consultorioId>` (sin sobrescribirlos si ya están presentes). El API Gateway usa el consultorio para filtrar profesionales, procedimientos y pacientes (ver [`04-auth-sesion-multi-tenant.md`](../documentacion-back/04-auth-sesion-multi-tenant.md)).
* **`window.GOOGLE_CLIENT_ID`:** El [`index.html`](file:///Users/usuario/Desktop/nx-boilerplate/app-shell/src/index.html) del Host define el `client_id` público de Google OAuth que usa el MFE `Login` cuando se carga dentro del Host.
* **Fuera de alcance actual:** Un `AuthGuard` que bloquee las rutas sin sesión y la rotación periódica del `refresh_token` quedan para una fase posterior.

---

## 5. Ecosistema de Librerías Compartidas de Frontend (`libs/shared/*`)

Todos los Microfrontends orquestados por el `app-shell` se apoyan en cinco librerías transversales:

1. **`@nx-boilerplate/layouts` ([`libs/shared/layouts/src/index.ts`](file:///Users/usuario/Desktop/nx-boilerplate/libs/shared/layouts/src/index.ts)):**
   * **Navegación y Tablas:** `TabsCollectionComponent` (`lib-tabs-collection`), `DataTableComponent` (`lib-data-table`), `MetricCardComponent`.
   * **Modales Transversales:**
     * `AsideModalComponent` y `AsideModalService`: Panel lateral deslizante reutilizable para visualizar detalles o formularios contextuales (usado en `lista-profesionales` e `historial-pacientes`).
     * `ConfirmationModalComponent`: Diálogo estándar de confirmación y alertas de bloqueo.
     * `AgendarModalComponent`: Modal de reserva de turno en calendario.
   * **Pasos de Formularios Dumb (`forms/`):**
     * `ui-appointment-steps`: `StepCedulaComponent` (configurable con input `subject`), `StepPersonalInfoComponent`, `StepProcedureSelectionComponent`.
     * `ui-procedure-steps`: `StepProcedureNameComponent`, `StepProcedurePricingComponent`, `StepProcedureSummaryComponent`.
     * `ui-professional-steps`: `StepProfessionalInfoComponent`, `StepProfessionalScheduleComponent`, `StepProfessionalProceduresComponent`.
2. **`@nx-boilerplate/data-access` ([`libs/shared/data-access/src/index.ts`](file:///Users/usuario/Desktop/nx-boilerplate/libs/shared/data-access/src/index.ts)):**
   * `ApiClientService`: Cliente HTTP tipado que desenvuelve respuestas `IApiResponse<T>`.
   * `loaderInterceptor` y `LoaderStateService`: Interceptor funcional y estado global con Signals para indicadores de carga.
   * `SessionStateService` y `sessionTokenInterceptor`: Sesión reactiva del usuario (persistida en `localStorage`) e inyección automática de `Authorization` y `X-Consultorio-Id`.
3. **`@nx-boilerplate/theme` ([`libs/shared/theme/src/lib/_theme.scss`](file:///Users/usuario/Desktop/nx-boilerplate/libs/shared/theme/src/lib/_theme.scss)):**
   * Sistema de diseño Material Design 3 con módulos SCSS dedicados (`_buttons.scss`, `_forms.scss`, `_modals.scss`, `_navigation.scss`, `_stepper.scss`, `_tabs.scss`).
4. **`@nx-boilerplate/utils` ([`libs/shared/utils/src/index.ts`](file:///Users/usuario/Desktop/nx-boilerplate/libs/shared/utils/src/index.ts)):**
   * Utilidades puras de fecha y negocio: `getNextWorkingDays` (cálculo de días hábiles del calendario) y `calculateAgeFromBirthDate` (cálculo exacto de edad para la ficha demográfica).
5. **`@nx-boilerplate/ui-charts` ([`libs/shared/ui-charts/src/index.ts`](file:///Users/usuario/Desktop/nx-boilerplate/libs/shared/ui-charts/src/index.ts)):**
   * Componente envoltorio de Chart.js reactivo con Signals.

---

## 6. Comandos de Verificación (Nx)

```bash
# Levantar el Host en puerto 4200 junto con los remotes
npx nx serve app-shell

# Compilar el Host y todos los MFEs activos
npx nx run-many -t build -p app-shell agendador-citas lista-profesionales procedimientos-medicos historial-pacientes

# Ejecutar pruebas unitarias del Host
./node_modules/.bin/vitest run --config app-shell/vite.config.mts
```
