# Lista de Profesionales (MFE `lista-profesionales`)

> **Ficha Técnica del Módulo**  
> * **Ubicación en Monorepo:** `apps/lista-profesionales`  
> * **Tipo de Módulo:** MFE Angular 21+ (Remote de Module Federation, Standalone + Zoneless + Signals)  
> * **Tags Nx (`project.json`):** `["scope:frontend", "type:app"]`  
> * **Puertos de Desarrollo:** `4203` (`serve`) y `4213` (`serve-static`)  
> * **Ruta en Host (`app-shell`):** `http://localhost:4200/profesionales` (alias `/lista-profesionales`)  
> * **Estado:** Activo / Implementado (Listado Activos/Inactivos, Detalle en Aside Modal, Stepper de Alta/Edición de 4 pasos y Baja/Reactivación Lógica)  
> * **Nexo Padre:** [Volver a `app-shell.md`](./app-shell.md)

---

## 1. Propósito y Alcance de Negocio

El microfrontend **`lista-profesionales`** es el módulo administrativo encargado de gestionar el directorio de médicos especialistas de la clínica, sus horarios laborales base y los procedimientos que están habilitados para realizar:

1. **Directorio Reactivo con Filtro Activos / Inactivos:** Presenta el listado de profesionales en una tabla (`lib-data-table`) con búsqueda instantánea, ordenamiento por columnas y conmutador de estado (`Activos` vs `Inactivos`).
2. **Inspección Detallada en Panel Lateral (`AsideModalService`):** Permite abrir una vista lateral deslizante (`ProfesionalDetailComponent`) con la ficha completa del especialista, su jornada laboral, receso de almuerzo y los nombres legibles de sus procedimientos asignados.
3. **Formulario Guiado de 4 Pasos (Modo Dual Alta y Edición):** Utiliza un stepper vertical lineal (`mat-stepper`) que valida identificación (con detección local y remota de cédula duplicada), datos personales, configuración de horario laboral (`scheduleRangeValidator`) y asignación de procedimientos con resumen previo al guardado.
4. **Baja Lógica y Reactivación con Optimistic UI:** Permite desactivar o reactivar especialistas mediante modales de confirmación (`ConfirmationModalComponent`) actualizando la interfaz de inmediato y revirtiendo en caso de fallo de red.
5. **Aislamiento por Consultorio y Restricción de Alta:** El listado muestra únicamente los profesionales del consultorio de la sesión activa (el API Gateway filtra por `X-Consultorio-Id`). Si el consultorio **no tiene correos afiliados** (consultorio unipersonal, `workspace.hasAffiliates === false`), la pestaña **"Agregar Profesional"** y el botón **"Agregar nuevo"** quedan **deshabilitados**; el médico solo gestiona su propio perfil y calendario.

---

## 2. Diagrama de Arquitectura y Flujo de Componentes

```mermaid
graph TD
    Shell["app-shell (Host :4200)\nRuta: /profesionales"] -->|"loadRemote('lista-profesionales/Routes')"| Entry["RemoteEntryComponent (Tab Host)"]
    
    Entry --> Tabs["lib-tabs-collection (preserveContent=true)"]
    
    subgraph Tab_1 ["Pestaña 1: Lista de Profesionales"]
        List["ProfesionalesListComponent"]
        List --> Toggle["MatButtonToggle (Activos / Inactivos)"]
        List --> DT["lib-data-table"]
        List --> Aside["AsideModalService -> ProfesionalDetailComponent"]
        List --> Confirm["MatDialog -> ConfirmationModalComponent"]
    end

    subgraph Tab_2 ["Pestaña 2: Agregar / Editar Profesional"]
        Form["ProfesionalesFormComponent (Smart Stepper)"]
        Form --> S1["StepCedulaComponent (subject='Profesional')"]
        Form --> S2["StepProfessionalInfoComponent (Dumb)"]
        Form --> S3["StepProfessionalScheduleComponent (Dumb + scheduleRangeValidator)"]
        Form --> S4["StepProfessionalProceduresComponent (Dumb + Resumen)"]
    end

    Tabs --> List
    Tabs --> Form

    Entry & List & Form -.-> SSOT["ProfesionalesAdminService (SSOT)"]
    SSOT -->|"ApiClientService (/api/doctors & /api/procedures)"| GW["API Gateway (:3000)"]
```

---

## 3. Componentes y Capa de Presentación

### 3.1 `RemoteEntryComponent` (Orquestador de Pestañas)
* **Ubicación:** [`apps/lista-profesionales/src/app/remote-entry/remote-entry.component.ts`](file:///Users/usuario/Desktop/nx-boilerplate/apps/lista-profesionales/src/app/remote-entry/remote-entry.component.ts)
* **Responsabilidad:**
  * Inicializa la carga del catálogo de profesionales (`loadProfesionales()`) y de procedimientos (`loadProcedures()`).
  * Renderiza `<lib-tabs-collection [preserveContent]="true">` alternando dinámicamente la etiqueta y el icono de la segunda pestaña según `profesionalesService.isEditMode()`:
    * Modo Alta: **`Agregar Profesional`** (`person_add`).
    * Modo Edición: **`Editar Profesional`** (`edit_note`).
  * **Deshabilitación de la pestaña de alta:** la segunda pestaña recibe `disabled: !isEdit && !canAddProfessionals()`. Si el consultorio no tiene afiliados queda deshabilitada, pero se habilita temporalmente en modo edición (al pulsar **Editar** sobre el propio perfil).

### 3.2 `ProfesionalesListComponent` (Directorio y Acciones)
* **Ubicación:** [`apps/lista-profesionales/src/app/components/profesionales-list/profesionales-list.component.ts`](file:///Users/usuario/Desktop/nx-boilerplate/apps/lista-profesionales/src/app/components/profesionales-list/profesionales-list.component.ts)
* **Características Clave:**
  * **Filtro Reactivo (`viewFilter`):** Señal `'activos' | 'inactivos'` que alimenta la señal computada `displayedProfesionales`.
  * **Vista de Detalle Lateral (`onViewProfessional`):** Invoca `AsideModalService.open()` de `@nx-boilerplate/layouts` proyectando [`ProfesionalDetailComponent`](file:///Users/usuario/Desktop/nx-boilerplate/apps/lista-profesionales/src/app/components/profesional-detail/profesional-detail.component.ts) (`width: '480px'`) y resolviendo los códigos `PROC-XXX` a sus nombres comerciales mediante `resolveProcedureNames()`. Además, expone visualmente el **Acto Administrativo** o resolución médica del profesional si fue registrado.
  * **Edición (`onEdit`):** Carga el profesional en el SSOT (`goToEdit(prof)`) y conmuta automáticamente a la pestaña del formulario.
  * **Botón "Agregar nuevo":** Se deshabilita (`[disabled]="!canAddProfessionals()"`) cuando el consultorio no tiene afiliados.
  * **Desactivación y Reactivación (`onDelete` / `onReactivate`):** Abre `ConfirmationModalComponent` y ejecuta la mutación con Optimistic UI.

### 3.3 `ProfesionalesFormComponent` (Stepper Smart de 4 Pasos)
* **Ubicación:** [`apps/lista-profesionales/src/app/components/profesionales-form/profesionales-form.component.ts`](file:///Users/usuario/Desktop/nx-boilerplate/apps/lista-profesionales/src/app/components/profesionales-form/profesionales-form.component.ts)
* **Pasos del Formulario (Componentes Dumb en `@nx-boilerplate/layouts`):**
  1. **Paso 1 — Identificación (`StepCedulaComponent` con `subject="Profesional"`):**
     * En modo Alta, verifica localmente contra `profesionalesList()` que la cédula no esté duplicada antes de avanzar (`duplicateCedula`). En modo Edición, el campo cédula se deshabilita.
  2. **Paso 2 — Datos Personales y Especialidad (`StepProfessionalInfoComponent`):**
     * Captura `nombres`, `apellidos`, `email`.
     * **Selector de Especialidad Médica (`specialtyCategory`):** Desplegable `mat-select` conectado al catálogo oficial de categorías médicas (`GET /api/categories`). Al seleccionar una especialidad, se sincroniza bidireccionalmente el campo canónico `profesion` con su nombre oficial (`name`).
     * **Acto Administrativo (`actoAdministrativo`):** Campo de texto con prefijo `description`, placeholder `"Ej. Resolución No. 1234 de 2024"` y validación de longitud máxima (100 caracteres) para soportar resoluciones ministeriales o acuerdos de habilitación.
  3. **Paso 3 — Horario Laboral (`StepProfessionalScheduleComponent`):**
     * Selección de días laborales (`LUNES` a `SABADO`), `horaInicio`, `horaFin` y switch opcional `tieneReceso` (`recesoAlmuerzo.inicio` y `fin`).
     * Validado por [`scheduleRangeValidator`](file:///Users/usuario/Desktop/nx-boilerplate/apps/lista-profesionales/src/app/utils/schedule.validator.ts) para garantizar que `horaInicio < horaFin` y que el receso de almuerzo esté estrictamente contenido dentro de la jornada laboral.
  4. **Paso 4 — Procedimientos y Confirmación (`StepProfessionalProceduresComponent`):**
     * Selector múltiple alimentado por el catálogo real de procedimientos (`GET /api/procedures`) y tarjeta de resumen consolidado (`ProfessionalSummaryData`) que previsualiza los datos personales, especialidad, acto administrativo registrado y jornada laboral.

---

## 4. Servicio SSOT (`ProfesionalesAdminService`)

* **Ubicación:** [`apps/lista-profesionales/src/app/services/profesionales-admin.service.ts`](file:///Users/usuario/Desktop/nx-boilerplate/apps/lista-profesionales/src/app/services/profesionales-admin.service.ts)
* **Señales Expuestas (`asReadonly`):**
  * `profesionalesList`: Lista completa de profesionales (`includeInactive: 'true'`).
  * `procedures`: Catálogo de procedimientos para cruce de nombres y selector del paso 4.
  * `categories`: Catálogo de especialidades médicas activas consultadas desde `GET /api/categories`.
  * `activeTab`: Pestaña activa (`PROFESIONALES_TABS.LIST` o `PROFESIONALES_TABS.FORM`).
  * `editingProfessional` e `isEditMode`: Controlan si el formulario opera en modo creación (`POST /api/doctors`) o edición (`PATCH /api/doctors/:cedula`), propagando `specialtyCategory` y `actoAdministrativo`.
  * `isLoading`, `error` (estado de la tabla) separados de `isSaving`, `saveError` (estado del formulario).
  * `canAddProfessionals` (computed): `false` cuando hay sesión y el consultorio no tiene afiliados. Usa `SessionStateService.currentWorkspace().hasAffiliates`; para sesiones antiguas sin ese indicador, aplica un respaldo: lista con un único profesional que coincide con el correo del usuario. `goToCreate()` y `setActiveTab(FORM)` ignoran el alta cuando es `false` (salvo modo edición).
* **Operaciones HTTP Conectadas al API Gateway ([`03-procedures-doctors-service.md`](../documentacion-back/03-procedures-doctors-service.md)):**
  * `GET /api/doctors?includeInactive=true` (filtrado por `X-Consultorio-Id`)
  * `GET /api/categories` (`loadCategories`)
  * `GET /api/procedures`
  * `POST /api/doctors` (`createProfesional` con `specialtyCategory` y `actoAdministrativo`)
  * `PATCH /api/doctors/:cedula` (`updateProfesional` y `reactivateProfesional`)
  * `DELETE /api/doctors/:cedula` (`deleteProfesional`)

---

## 5. Comandos de Verificación (Nx)

```bash
# Servir el MFE de forma aislada (puerto 4203)
npx nx serve lista-profesionales

# Ejecutar suite de pruebas unitarias (Vitest)
./node_modules/.bin/vitest run --config apps/lista-profesionales/vite.config.mts

# Verificar tipado estricto TypeScript
./node_modules/.bin/tsc -p apps/lista-profesionales/tsconfig.app.json --noEmit
```
