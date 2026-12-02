# Arquitectura y Componentes del ERP LibreCarga

Documento técnico de referencia sobre la arquitectura, el flujo operativo de punta a punta, los 37 módulos funcionales de `src/features/`, el backend en PostgreSQL/Supabase y las integraciones externas de **LibreCarga**.

---

## 1. Visión General y Arquitectura del ERP

### 1.1 Stack Tecnológico y Dependencias Clave

- **Frontend / Build**: React `^19.3.1`, TypeScript `^6.0.3`, Vite `^8.4.0` (`@vitejs/plugin-react-swc`), Bun `1.4.4`, Node `26.13.0` (`package.json`).
- **Enrutamiento y Estado de URL**: `react-router` `8.5.3` (`BrowserRouter`, `Routes`, `Route`) y `nuqs` `2.10.3` (`NuqsAdapter`).
- **Datos y Estado de Servidor**: `@tanstack/react-query` `5.108.4` (`src/lib/query/queryClient.ts`, `staleTime: 60_000`, `gcTime: 5 * 60_000`, reintentos acotados excluyendo 4xx/`PGRST`/`42501`/`P0001`) + persistencia selectiva en almacenamiento local únicamente para tipos de cambio públicos (`bootstrapQueryPersister`).
- **Backend / BaaS / Esquema**: `@supabase/supabase-js` `2.119.2`, PostgreSQL (Supabase), `drizzle-orm` `^0.45.4` / `drizzle-kit`, `facturapi` `6.1.0` (dev/Edge).
- **UI y Formularios**: Tailwind CSS v4 (`@tailwindcss/vite`, `@tailwindcss/postcss`), Radix UI (`@radix-ui/react-*`), `lucide-react`, `cmdk`, `sonner`, `recharts`, `@tanstack/react-table`, `@tanstack/react-virtual`, `@dnd-kit/core`, `react-hook-form` + `@hookform/resolvers` + `zod` `^4.6.7`.
- **Documentos, Cálculo y Utilidades**: `@react-pdf/renderer` `4.9.2`, `xlsx`, `papaparse`, `jszip`, `file-saver`, `decimal.js`, `currency.js`, `date-fns`, `libphonenumber-js`, `use-debounce`.
- **Observabilidad y Calidad**: `@sentry/react` / `@sentry/core` `11.20.0` (arranque diferido en *idle* vía `startServices` en `src/lib/bootstrap/startServices.ts`), `vitest` `5.1.2`, `@playwright/test`, `eslint`, `knip`.

**Árbol raíz (`src/main.tsx` → `src/App.tsx`)**:
`src/main.tsx` monta `QueryClientProvider` → `ThemeProvider` → `AuthProvider` → `OrganizationProvider` → `App`. `src/App.tsx` envuelve `ErrorBoundary`, `TooltipProvider`, `Toaster`, `ErrorDetailsDialog`, `BrowserRouter`, `NuqsAdapter`, `BreadcrumbProvider`, `DemoModeBanner`, `Suspense` y `AppRoutes`.

---

### 1.2 Arquitectura de Enrutamiento, Layouts y Roles (RBAC)

`AppRoutes` (`src/routes.tsx`) compone 6 grupos de rutas *lazy-loaded*:

| Grupo | Archivo | Prefijo / Alcance | Guard y Layout |
| :--- | :--- | :--- | :--- |
| **Públicas** | `src/routes/publicRoutes.tsx` | `/`, `/login`, `/reset-password`, `/tracking/:token`, `/ayuda`, `/legal/*`, `/recursos/*`, `/onboarding`, `/portal/proformas/:token`, `/sin-acceso`, `*` | Sin auth (o auth inicial en `/onboarding`); `HomeRoute` (`src/features/marketing/routes/HomeRoute.tsx`) |
| **Portal Cliente** | `src/routes/portalRoutes.tsx` | `/portal/*` | `PortalProtectedRoute` (`role === "cliente"`) + `PortalLayout` |
| **Portal Agente** | `src/routes/agenteRoutes.tsx` | `/agente/*` | `AgenteProtectedRoute` (`role === "agente_carga"`) + `AgenteLayout` |
| **Portal Broker** | `src/routes/brokerRoutes.tsx` | `/broker/*` | `BrokerProtectedRoute` (`role === "broker"`) + `BrokerLayout` |
| **Plataforma Admin** | `src/routes/adminRoutes.tsx` | `/admin/*` | `ProtectedRoute allowedRoles={["super_admin"]}` + `AdminLayout` (`src/features/admin/components/AdminLayout.tsx`) |
| **ERP Interno** | `src/routes/appRoutes.tsx` (+ `src/routes/crmRoutes.tsx`) | `/inicio`, `/dashboard`, `/operaciones`, `/embarques/*`, `/facturacion/*`, `/proformas/*`, `/compras/*`, `/cobranza/*`, `/tesoreria/*`, `/comisiones`, `/costeo/*`, `/profit/*`, `/clientes/*`, `/cotizaciones/*`, `/reportes/*`, `/crm/*`, `/bitacora`, `/papelera`, `/idempotencia`, `/auditoria`, `/usuarios`, `/configuracion` | `ProtectedRoute` + `Layout` (`src/components/layout/Layout.tsx`). `PrecargaRutasFrecuentes` (`src/routes/PrecargaRutasFrecuentes.tsx`) precarga chunks internos en *idle* excluyendo portales externos. |

**Modelo RBAC (19 roles en `app_role`)**:
- `AppRole` (`src/types/appRole.ts`): derivado de `Enums<"app_role">` (`admin`, `operador`, `viewer`, `super_admin`, `cliente`, `vendedor`, `admin_org`, `gerente_operaciones`, `coordinador_logistico`, `ejecutivo_pricing`, `contador`, `tesorero`, `customer_service`, `gerente_visor`, `gerente_comercial`, `auxiliar_contable`, `ejecutivo_cobranza`, `agente_carga`, `broker`).
- **Jerarquía espejo de BD**: `ROLE_EQUIVALENTS`, `roleSatisfies` y `anyRoleSatisfies` en `src/lib/auth/roleHierarchy.ts` replican `public.has_role()`.
- **Matriz ruta → rol (fuente única)**: `ROLE_ROUTE_MATRIX`, `getRouteRoles` y `hasRouteAccess` en `src/lib/access/roleRouteMatrix.ts` + conjuntos en `src/lib/access/roleRouteSets.ts` (política *fail-closed*: deniega rutas no listadas fuera de `RUTAS_LIBRES`). Consumida por `guarded()` en `appRoutes.tsx`, `useAppSidebarSections` (`src/hooks/layout/useAppSidebarSections.ts`) y `buscarPaginas` (`src/features/search/domain/paginas.ts`).
- **Capacidades granulares de UI**: `src/lib/access/permissionMatrix.ts` (y submódulos `.cotizaciones.ts`, `.crm.ts`, `.finanzas.ts`, `.operaciones.ts`) + hook `usePermissions()` (`src/hooks/shared/usePermissions.ts`) evaluados sobre `effectiveRole`.
- **Confinamiento y redirección**: `resolveLandingRoute` (`src/features/auth/domain/auth.ts`) y `resolveProtectedRouteRedirect` (`src/features/auth/utils/resolveProtectedRouteRedirect.ts`) confinan `cliente` → `/portal`, `agente_carga` → `/agente`, `broker` → `/broker`; envían `super_admin` en `/` o `/dashboard` → `/admin` (permitiendo operar módulos internos al seleccionar un tenant); y fuerzan `/onboarding` cuando `organization.onboarding_completado === false` para `admin`/`admin_org`.

---

### 1.3 Multi-Tenancy (Organización Activa y Membresías)

- **Resolución de sesión y perfil**: `AuthProvider` (`src/lib/contexts/AuthContext.tsx`) combina `useAuthSession` + `useAuthProfile` (`src/lib/contexts/auth/useAuthProfile.ts`), consultando la RPC `get_user_context` vía `fetchUserContext` (`src/features/auth/services/session.ts`) que retorna `{ role, orgRole, organizationId, organization }`.
- **Rol efectivo (`effectiveRole`)**: En `AuthContext.tsx`, si `profile.role === "super_admin"` se conserva `super_admin`; de lo contrario se usa `orgRoleSeguro ?? profile.role` (ignorando `orgRole === "super_admin"` como blindaje de plataforma).
- **Token volátil separado**: `AuthSessionProvider` / `useAuthSessionToken` (`src/lib/contexts/auth/AuthSessionContext.tsx`) aísla `Session` para evitar re-renders globales en cada `TOKEN_REFRESHED`.
- **Contexto de organización (`OrganizationProvider` / `useOrganization`, `src/lib/contexts/OrganizationContext.tsx`)**:
  - Usuarios regulares: reutilizan `organizationId` y `organization` de `AuthContext`.
  - `super_admin`: usa `useSuperAdminOrgs` (`src/lib/contexts/organization/useSuperAdminOrgs.ts`) que carga `listActiveOrganizations()` y `getSuperAdminOrg()` (RPC `org_scope`), y permite cambiar/limpiar tenant con `setSuperAdminOrg(id)` (RPC `set_super_admin_org` en `src/services/organization/index.ts`), invalidando queries no-`auth` y sincronizando `syncActiveOrganizationScope` y Sentry (`syncSentryActiveOrg`).
  - UI de selección: `OrgSwitcher` (`src/components/layout/OrgSwitcher.tsx`), `TenantContextBanner` (`src/components/layout/TenantContextBanner.tsx`) y `SeleccionaOrganizacion` (en `Layout.tsx` cuando `requiereSeleccionOrg` es `true`).
- **Hooks estándar de tenant**: `useOrgActiva()` (`src/hooks/shared/useOrgActiva.ts`, fuente única para escrituras/validaciones) y `useOrgFilter()` (`src/hooks/shared/useOrgFilter.ts`, expone `{ organizationId, orgListo }` para queries).
- **Aislamiento de sesión/caché**: Al cambiar de usuario o ejecutar `signOut`, `AuthProvider` limpia cachés mediante `purgeSessionCache`, `clearAllDrafts`, `clearAllEmbarqueDrafts`, `clearSessionBrowserState` y `clearPersistedQueryCache`.

---

### 1.4 Servicios Compartidos e Infraestructura de PDFs

- **Servicios compartidos (`src/services/`)**:
  - `bitacora/registrar.ts`: `registrarActividad()` *fire-and-forget* vía RPC `registrar_bitacora` (`SECURITY DEFINER`), validando `authScope`.
  - `observability/logClientError.ts`: invoca Edge Function `client-error-log` con *scrub* de PII/URLs y *throttle* en memoria (`VENTANA_DEDUPE_MS`, `MAX_REPORTES_SESION`).
  - `storage/orgPath.ts` y `storage/facturas.ts`: resuelven `current_user_org_id` para rutas `{org}/...` en bucket `documentos` (`buildMsdsPath`, `buildCotizacionDocPath`, `buildEmbarqueDocOrgPath`) y generan *signed URLs* (`getFacturaSignedUrl`) para el bucket privado `facturas`.
  - `userManagement/invoke.ts`: `invokeUserManagement` invoca `user-management` con `ensureFreshSession` y un reintento automático ante `401`.
  - `emails/contactosCliente.ts`: `fetchContactosClienteConEmail`.
- **Generación de PDFs (`src/pdf/`)**:
  - Renderizado *lazy* de `@react-pdf/renderer` en `descargarPdf` (`src/pdf/render/descargarPdf.ts`, instrumentado con spans/métricas Sentry `pdf.render` y `pdf.size_kb`, y validación de `authScope`) y `PdfPreview` (`src/pdf/render/PdfPreview.tsx`).
  - Fuentes Inter registradas en `registerPdfFonts` (`src/pdf/theme/fonts.ts`).
  - Emisor fiscal/comercial aislado en `src/features/configuracion/services/emisorPdf.ts` (re-exportado por `src/pdf/emisor.ts`: `cargarEmisorEmpresa`, `cargarEmisorDocumento`, `cargarEmisorEntidad`, `cargarEmisorReporte`), validando coincidencia con `scope.organizationId`.
  - Documentos en `src/pdf/documents/`: `CotizacionDocument`, `ProformaDocument`, `ProformaConsolidadaDocument`, `EstadoCuentaDocument`, `EstadoCuentaBancarioDocument`, `EstadoCuentaProveedorDocument`, `RentabilidadDocument`, `ReporteCarteraDocument`, `ReporteEERRDocument`, `ReporteEjecutivoDocument`, `ReportePresupuestoDocument`, `ReporteTesoreriaDocument`, `BitacoraTesoreriaDocument`, `LibroPagosDocument`, `TarifarioDocument`.

---

## 2. Mapa de Flujo End-to-End del Negocio

El ERP sigue una cadena estricta de trazabilidad (**Comercial → Operativo → Financiero/Fiscal**) bajo una política *tarifa-first*: ningún embarque nace sin una cotización aceptada (y ninguna factura de venta nace sin conceptos de embarque/proforma, salvo notas/sustituciones controladas).

```mermaid
flowchart LR
    subgraph COMERCIAL ["1. Comercial y Pricing"]
        PB["Portal Broker<br/>(/broker)"] -->|broker_* RPCs| CRM["CRM<br/>(Leads, Empresas, Oportunidades)"]
        CRM -->|Solicitud Pricing| PR["Pricing<br/>(crm_solicitudes_pricing)"]
        PA["Portal Agente<br/>(/agente)"] -->|Tarifas pendientes| COST["Costeo / Tarifario<br/>(costeo_tarifas)"]
        COST <-->|Coincidencias y recargos| PR
        PR -->|Prellena tarifa| COT["Cotización<br/>(Wizard multimodo + Handover)"]
        CRM -->|crm_vincular_cotizacion| COT
        PC["Portal Cliente<br/>(/portal)"] <-->|Solicita / Responde| COT
    end

    subgraph OPERATIVO ["2. Operación y Expediente"]
        COT -->|Aceptada: crear_embarque_borrador_desde_cotizacion| EMB["Embarques<br/>(1 Embarque : N Contenedores)"]
        OP["Operaciones<br/>(Tablero + Coordinadores)"] -->|Asigna coordinador| EMB
        EMB <-->|Tracking, garantías| PA
        EMB <-->|Timeline, docs| PC
        EMB -->|Conceptos de venta| PROF["Proformas<br/>(Agrupación y aprobación)"]
    end

    subgraph FINANCIERO ["3. Financiero, Fiscal y Auditoría"]
        PROF -->|convertir_proformas_a_factura| FAC["Facturación CFDI 4.0<br/>(Facturapi: Emitir, NC, REP)"]
        FAC -->|Saldos abiertos| COB["Bandejas / Cobranza / CxC<br/>(Aging, Recordatorios, Lote)"]
        EMB -->|Costos y facturas entrantes| CXP["CxP / Compras / Anticipos<br/>(XML/PDF IA, SAT, Aprobación)"]
        COB -->|Cobros| TES["Tesorería<br/>(Bancos BBVA, Conciliación, Flujo)"]
        CXP -->|Pagos| TES
        FAC -->|Pagos cobrados| COM["Comisiones<br/>(KAM + Espejo Broker)"]
        FAC & CXP & COM --> PNL["Profit / Presupuesto /<br/>Reportes / Dashboards / Auditoría"]
    end
```

### Conexiones clave entre etapas
1. **Comercial → Operativo**: Al autorizar una cotización se genera un *handover* en `cotizacion_handovers` con coordinador asignado; al aceptarse (internamente o desde el Portal Cliente), `crear_embarque_borrador_desde_cotizacion` revalida vigencia de tarifa y crea el embarque en borrador.
2. **Operativo → Facturación (Venta)**: En `Embarques`, los `conceptos_venta` elegibles se agrupan en `Proformas` (`crear_proforma_atomica`), se aprueban (internamente o vía enlace público `/portal/proformas/:token`) y se convierten N:1 a borrador de factura CFDI (`convertir_proformas_a_factura`) con separación por moneda.
3. **Operativo → CxP (Costo)**: Los `conceptos_costo` del embarque se cotejan contra facturas entrantes de proveedores/agentes (XML CFDI o PDF internacional parseado con IA) y anticipos vinculados (`anticipos-proveedor`), alimentando el P&L por embarque (`pnl_financiero_embarque`).
4. **Facturación / CxP → Tesorería → Comisiones y Análisis**: Los cobros de CxC (`registrar_pago_factura_atomico`) disparan el timbrado de REP y devengan comisiones (`comisiones_devengadas` para KAM y espejo broker). Los movimientos bancarios importados en `Tesorería` se concilian contra cobros CxC y pagos CxP (`conciliar_movimiento_pago`), cerrando el ciclo hacia `Profit` (EERR), `Presupuesto`, `DashboardEjecutivo` y `Auditoria`.

---

## 3. Detalle de Cada Componente / Módulo (`src/features/`)

### 3.1 Plataforma, Acceso y Transversales

| Módulo | Para qué sirve y cómo funciona | Archivos, rutas y símbolos clave |
| :--- | :--- | :--- |
| **`auth`** | Autenticación, recuperación de contraseña, resolución de contexto de sesión/organización y guardas de acceso por rol/portal. | `features/auth/services/session.ts` (`fetchUserContext` → RPC `get_user_context`), `domain/auth.ts` (`resolveLandingRoute`), `utils/resolveProtectedRouteRedirect.ts`. |
| **`onboarding`** | Flujo inicial de configuración para nuevas organizaciones (`admin` / `admin_org`) cuando `onboarding_completado === false`. | `routes/Onboarding.tsx` (`/onboarding`), `services/completeOnboarding.ts` (RPC `complete_onboarding`). |
| **`admin`** | Consola de plataforma (`super_admin`) para gestionar organizaciones, auditoría global, leads de demo, diagnóstico Sentry, papelera e idempotencia. | `components/AdminLayout.tsx`; `routes/AdminDashboard.tsx`, `AdminOrganizaciones.tsx`, `AdminOrgDetalle.tsx`, `AdminAuditoriaPlataforma.tsx`, `AdminConfiguracion.tsx`, `AdminDemoLeads.tsx`, `Diagnostico.tsx`, `SentryDiagnostico.tsx`, `Idempotencia.tsx`, `Papelera.tsx` (y subcarpetas `admin-org/`, `papelera/`). |
| **`configuracion`** | Administración de parámetros de la organización, perfil fiscal del emisor para PDFs/CFDIs y usuarios internos. | `src/features/configuracion/services/emisorPdf.ts` (`cargarEmisorEmpresa`, `cargarEmisorDocumento`, `cargarEmisorEntidad`, `cargarEmisorReporte`), rutas `/configuracion` y `/usuarios`. |
| **`notificaciones`** | Centro de notificaciones internas en tiempo real por usuario y organización con marcado individual/masivo. | `hooks/useNotificacionesInternas.ts`, `services/notificacionesInternas.ts` (`subscribeNotificaciones` vía `postgres_changes` sobre `notificaciones_internas`), `components/layout/NotificacionesPopover.tsx`. |
| **`search`** | Paleta de búsqueda global (`Cmd/Ctrl+K`) que combina resultados remotos en BD con catálogo local de páginas permitidas y recientes. | `components/GlobalSearch.tsx`, `hooks/useGlobalSearch.ts`, `services/busquedaGlobal.ts` (RPC `busqueda_global`), `domain/paginas.ts` (`buscarPaginas` filtrado por `hasRouteAccess`), `useRecentPages`. |
| **`marketing`** | Landing pública y manejo de ruta raíz (`HomeRoute`); controla disponibilidad de demo (actualmente deshabilitada). | `routes/HomeRoute.tsx`, `lib/demoAccessAvailability.ts` (`DEMO_ACCESS_AVAILABILITY = unavailable`). |
| **`legal`** | Páginas de términos, privacidad y documentos legales bajo `/legal/*` (`LEGAL_CONTENT_APPROVED = false`). | `src/features/legal/config.ts`, `src/routes/publicRoutes.tsx`. |
| **`dev`** | Herramientas exclusivas de desarrollo (`import.meta.env.DEV`), como previsualización directa de PDFs de cotización. | `routes/PdfPreviewCotizacion.tsx` (`/dev/pdf-preview/cotizacion/:id`). |

---

### 3.2 Comercial, Catálogos y Entidades

#### **`crm`** (`src/features/crm/`, `/crm/*`, con `AGENTS.md` local)
- **Para qué sirve**: Gestión comercial integral: Empresas (`estado_crm`: Lead, Sospechoso, Prospecto, Prospecto externo, Cliente), Contactos, Leads, Oportunidades (Kanban/lista), Actividades, Higiene de pipeline, Analítica/Forecast, Reportes dinámicos, Puntaje A/B/C, Solicitudes a Pricing y resolución de peticiones de Brokers.
- **Cómo funciona**: Modela relaciones M:N Empresas↔Contactos (`services/objetosCrm.ts`, `vinculosCrm.ts`) y propiedades dinámicas EAV (`propiedadesCrm.ts`, `valoresCrm.ts`). Convierte leads/sospechosos a prospecto (`crm_empresa_pasar_a_prospecto`, `crm_calificar_prospecto`), vincula o crea cotizaciones (`services/vincularCotizacion/vincularOCrear.ts` → `crm_vincular_cotizacion`), gestiona solicitudes a Pricing con validación de fechas de carga y adjuntos `MSDS-*.pdf` (`services/pricing/*`), y resuelve altas/vinculaciones enviadas desde el Portal Broker (`routes/BrokerSolicitudes.tsx`).
- **Piezas clave**: `routes/CrmDashboard.tsx`, `Oportunidades.tsx`, `OportunidadDetalle.tsx`, `Empresas.tsx`, `SolicitudesPricing.tsx`, `ReportesCrm.tsx`, `Higiene.tsx`, `Analitica.tsx`, `BrokerSolicitudes.tsx`; `components/pricing/BandejaPricingPanel.tsx`, `OportunidadKanban.tsx`, `Cliente360Panel.tsx`; `hooks/useFlujoPricing.ts`, `useOportunidades.ts`, `usePricingCrm.ts`; RPCs `crm_crear_oportunidad_con_empresa`, `crm_puntaje_detalle`, `crm_reporte_datos`, `crm_higiene_pipeline`, `crm_pricing_cambiar_estado`, `crm_pricing_recotizar`, `crm_pricing_costo_vs_real`, `crm_oportunidad_vendedor_externo`.

#### **`costeo`** (`src/features/costeo/`, `/costeo/*`, con `AGENTS.md` local)
- **Para qué sirve**: Catálogo y administración de tarifas de compra (Marítimo, Aéreo por tramos, Terrestre), recargos (`costeo_tarifa_recargos`), catálogo de cargos (`domain/catalogoCargos`), rutas, agentes, condiciones de demoras por naviera y Tarifario unificado.
- **Cómo funciona**: Alimenta coincidencias en Pricing (`tarifario/coincidencias`, `crm_aplicar_tarifa_tarifario`) y costos base/recargos en `Cotización` (`tarifaVinculada.ts`, `tarifaMultimodoVinculada.ts`). Recibe y aprueba/rechaza tarifas capturadas por agentes externos en `Portal Agente` (`services/aprobacion.ts` → `agente_aprobar_tarifa`) y da de alta agentes provisionales en `Proveedor` (`inviteAgentePortal.ts`).
- **Piezas clave**: `routes/CosteoTarifario.tsx`, `CosteoTarifas.tsx`, `CosteoBuscar.tsx`, `CosteoRutas.tsx`, `CosteoAgentes.tsx`, `CosteoNavieras.tsx`, `CosteoDemorasVenta.tsx`; `tarifario/TarifasBaseTab.tsx`, `CargosTab.tsx`; RPCs `crear_tarifa_con_recargos_rpc`, `actualizar_tarifa_con_recargos_rpc`, `reemplazar_demoras_tramos_rpc`, `get_top_tarifas`.

#### **`cotizacion`** (`src/features/cotizacion/`, `/cotizaciones/*`, con `AGENTS.md` local)
- **Para qué sirve**: Cotizador multimodo (Marítimo FCL/LCL, Aéreo, Terrestre FTL/LTL/Arrastre) e informativas; cálculo de costos internos vs conceptos de venta, margen USD, autorización, envío por correo, handover operativo y conversión a embarque.
- **Cómo funciona**: Recibe contexto de `CRM/Pricing` (`services/wizard/paso1Crm.ts`, `prefillTarifaAerea.ts`) y tarifas de `Costeo`. Evalúa reglas fiscales ISR/RESICO (`evaluar_documento_isr_resico`), gestiona autorización (`solicitar_autorizacion_cotizacion` / `autorizar_cotizacion`) creando el handover en `cotizacion_handovers` (`services/handover.ts`), convierte prospectos a clientes (`convertir_prospecto_a_cliente_rpc`), recibe respuesta desde `Portal Cliente` (`portal_responder_cotizacion`) y al aceptarse genera el embarque borrador (`crear_embarque_borrador_desde_cotizacion`).
- **Piezas clave**: `routes/Cotizaciones.tsx`, `NuevaCotizacion.tsx`, `EditarCotizacion.tsx`, `CotizacionDetalle.tsx`, `NuevaCotizacionInformativa.tsx`, `CotizacionPlantillas.tsx`; `components/CotizacionWizardLayout.tsx`, `PasoResumenCotizacion.tsx`, `ResumenPL.tsx`; RPCs `siguiente_folio_cotizacion`, `actualizar_cotizacion_costos`, `revisar_cotizacion_fiscal`, `aplicar_plantilla_cotizacion`, `reactivar_cotizacion_rpc`, `crm_vincular_cotizacion_cliente_pricing`.

#### **`catalogos`** (`src/features/catalogos/`, sin ruta propia)
- **Para qué sirve**: Catálogos maestros compartidos: Puertos (UN/LOCODE), Navieras, Tipos de contenedor (normalización canónica), tasas de IVA y Tipo de cambio DOF / tasas de cambio.
- **Cómo funciona**: Expone selects y hooks reutilizables (`PortSelect`, `PortIdSelect`, `NavieraSelect`, `TipoContenedorSelect`, `TipoCambioFallbackBanner`) consumidos por `CRM`, `Costeo`, `Cotización`, `Embarques` y portales. Permite actualización manual de TC DOF por `super_admin`.
- **Piezas clave**: `hooks/usePuertos.ts`, `useNavieras.ts`, `useTiposContenedor.ts`, `useTipoCambioDof.ts`, `useExchangeRates.ts`, `useTasaIVA.ts`; `services/tipoCambioDof.ts` (RPC `tc_dof_upsert_manual`).

#### **`cliente`** (`src/features/cliente/`, `/clientes/*`)
- **Para qué sirve**: Directorio y ficha 360 de clientes: datos fiscales/crédito, exposición de crédito, reglas de autorización, contactos, lectura de CSF, usuarios del `Portal Cliente`, coordinador logístico asignado, rentabilidad y expediente documental.
- **Cómo funciona**: Recibe conversiones desde `CRM`/`Cotización` (`?nuevo=1`), asigna coordinador con `Operaciones`, administra accesos de `client_users` y valida límites de crédito para `Proformas`/`Facturación`.
- **Piezas clave**: `routes/Clientes.tsx`, `ClienteDetalle.tsx`; `hooks/useClienteDetalleController.ts`, `useExposicionCreditoCliente.ts`, `useRentabilidadClientes.ts`, `useClientUsersMutations.ts`, `useClienteDocumentos.ts`; RPCs `clientes_listado`, `crear_clientes`, `get_exposicion_credito_cliente`, `profit_por_cliente`, `revocar_usuario_portal_cliente`.

#### **`proveedor`** (`src/features/proveedor/`, `/compras/proveedores/*`)
- **Para qué sirve**: Directorio y ficha de proveedores/agentes (nacionales y extranjeros), alta provisional desde `Costeo` (`estado_alta='provisional'`) y aprobación por Contabilidad/Admin, estado de cuenta, movimientos e inteligencia.
- **Cómo funciona**: Conecta `Costeo` (agentes/tarifas), `Embarques` (cotejo de facturas entrantes) y `CxP` (bloqueo de facturas/pagos a provisionales no aprobados).
- **Piezas clave**: `routes/Proveedores.tsx`, `ProveedorDetalle.tsx`; `services/altaProvisional.ts`, `estadoCuenta.ts`, `estadoCuentaMovimientos.ts`, `proveedorInteligencia.ts`; RPCs `proveedores_listado`, `crear_agente_provisional`, `aprobar_proveedor_provisional`, `proveedor_estado_cuenta`, `proveedor_estado_cuenta_movimientos`, `proveedor_inteligencia`.

---

### 3.3 Operación, Expediente y Prefacturación

#### **`embarques`** (`src/features/embarques/`, `/embarques/*` y `/tracking/:token`)
- **Para qué sirve**: Núcleo operativo del expediente de carga (modelo 1 embarque ↔ N contenedores ISO 6346): ruta/fechas, tracking de hitos, documentos, costos y facturas entrantes, garantías, seguros, demoras, P&L financiero, conceptos de venta, facturación/proformas y cierre operativo/administrativo.
- **Cómo funciona**: Nace únicamente desde una cotización aceptada (`canCrear = false` en `routes/Embarques.tsx`). Centraliza 11 pestañas en `EmbarqueDetalle.tsx` (resumen, tracking, documentos, costos, garantías, seguros, pnl, facturación, conciliación, cierre, notas), publica hitos en `TrackingPublico.tsx` y portales, envía `conceptos_venta` elegibles a `Proformas` y coteja facturas entrantes con `CxP`/`Bandejas`.
- **Piezas clave**: `routes/Embarques.tsx`, `EmbarqueDetalle.tsx`, `EditarEmbarque.tsx`, `NuevoEmbarque.tsx`, `TrackingPublico.tsx`; RPCs `get_embarque_full`, `embarques_listado_pagina`, `pnl_financiero_embarque`, `avanzar_estado_embarque`, `entregar_embarque_con_fecha`, `validar_cierre_embarque`, `cerrar_embarque`, `forzar_cierre_embarque`, `reabrir_embarque`, `duplicar_embarque_completo`, `calcular_demoras_embarque`, `seguro_facturas_elegibles`, `set_garantia_estado`, `generar_expediente`.

#### **`operaciones`** (`src/features/operaciones/`, `/operaciones`)
- **Para qué sirve**: Tablero gerencial operativo con KPIs de cargas activas, capacidad en TEU, entregas/llegadas del mes, tendencia, desempeño por operador/coordinador, tarifas pendientes de aprobación y asignación de coordinadores logísticos.
- **Cómo funciona**: Consolida métricas de `Embarques`, consume `useTarifasPendientesAprobacion` de `Costeo` y administra la asignación de coordinadores de `Cliente` y handovers de `Cotización` (`services/coordinador.ts`).
- **Piezas clave**: `routes/Operaciones.tsx`, `components/DesempenoOperadores.tsx`, `OperacionesTendenciaChart.tsx`, `CoordinadorSelect.tsx`; `hooks/useOperacionesPageController.ts`, `useAsignacionCoordinador.ts`; RPCs `operaciones_stats`, `asignar_coordinador_cliente`, `reasignar_coordinador_handover`.

#### **`expediente`** (`src/features/expediente/`, sin ruta propia)
- **Para qué sirve**: Motor y UI compartida de cumplimiento documental (KYC) reutilizado por `Cliente` y `Proveedor` (vigencias, semáforo Vigente / Por vencer ≤30d / Vencido / Faltante, documento más reciente por tipo y porcentaje de completitud).
- **Cómo funciona**: Evalúa arreglos de documentos en memoria sin RPCs propios.
- **Piezas clave**: `domain/expediente.ts` (`calcularExpedienteDesde`, `estadoVigencia`, `ultimoPorTipo`), `components/ExpedienteResumenCard.tsx`, `expedienteColumns.tsx`, `SubirDocumentoDialog.tsx`.

#### **`proformas`** (`src/features/proformas/`, `/proformas` y `/portal/proformas/:token`, con `AGENTS.md` local)
- **Para qué sirve**: Prefacturación por embarque: agrupa `conceptos_venta` elegibles, calcula totales fiscales USD/MXN, gestiona aprobación interna/cliente (incluyendo enlace público `PortalProforma.tsx`), consolidación de múltiples proformas, cancelación/refacturación y conversión N:1 a borrador de factura CFDI.
- **Cómo funciona**: Puente directo entre `Embarques` y `Facturación`. Al convertir (`convertir_proformas_a_factura`) separa conceptos por moneda y respeta reglas de autorización y crédito del cliente.
- **Piezas clave**: `routes/ProformasListado.tsx` (reúsa `TabProformas` de `facturacion`), `ProformaDetalle.tsx`, `PortalProforma.tsx`; `services/crud.ts`, `convertirAFactura.ts`, `consolidar.ts`, `refacturar.ts`, `asignarConceptos.ts`, `respuestaCliente.ts`; RPCs `crear_proforma_atomica`, `asignar_conceptos_a_proforma`, `consolidar_proformas`, `aprobar_ajuste_consolidacion_proforma`, `convertir_proformas_a_factura`, `eliminar_proforma_rpc`, `refacturar_proforma_rpc`, `aceptar_proforma_sin_autorizacion`.

#### **`bandejas`** (`src/features/bandejas/`, `/cobranza`, `/compras/por-capturar`, `/compras/por-pagar`)
- **Para qué sirve**: Bandejas operativas de trabajo financiero diario: **Cartera / Cobranza** (facturas con saldo pendiente, recordatorios y cobro en lote) y **CxP** (buzón de facturas entrantes, por capturar ligadas a embarque y por pagar).
- **Cómo funciona**: Orquesta diálogos de `Cobranza` (`DialogRecordatorioCobranza`, `DialogCobroLoteCliente`) y `CxP` (`DialogNuevaFacturaProveedor`).
- **Piezas clave**: `routes/Cartera.tsx`, `CxpBuzonEntrantes.tsx`, `CxpPorCapturar.tsx`, `CxpPorPagar.tsx`; `hooks/useCarteraPage.ts`, `useBandejas.ts`, `useCapturaDesdeBuzon.ts`; RPCs `cartera_pendiente`, `cartera_pendiente_total`, `cxp_por_capturar`, `cxp_por_pagar`, `cxp_por_pagar_count`.

---

### 3.4 Portales Externos

| Módulo | Para qué sirve y cómo funciona | Rutas, servicios, hooks y RPCs clave |
| :--- | :--- | :--- |
| **`portal`** (`/portal/*`) | Portal para **Clientes** (`PortalProtectedRoute`, tabla `client_users`): dashboard con KPIs y próximos arribos, embarques (timeline, stepper, documentos), consulta/respuesta y solicitud de cotizaciones, facturas, estado de cuenta y notificaciones. | `routes/PortalDashboard.tsx`, `PortalEmbarques.tsx`, `PortalEmbarqueDetalle.tsx`, `PortalCotizaciones.tsx`, `PortalCotizacionDetalle.tsx`, `PortalFacturas.tsx`, `PortalFacturaDetalle.tsx`, `PortalEstadoCuenta.tsx`, `PortalPerfil.tsx`; `usePortalClientUsers`; RPCs `portal_solicitar_cotizacion_v2`, `portal_responder_cotizacion` (en `cotizacion`), `portal_embarques_distribucion`, `portal_factura_resumen_saldo`, `portal_update_contacto`, `notificacion_cliente_marcar_leida`. |
| **`portal-agente`** (`/agente/*`) | Portal para **Agentes de carga** (`AgenteProtectedRoute`, tabla `agente_users`): captura/edición/duplicado de tarifas marítimas (con flujo de aprobación en `Costeo`/`Operaciones`), seguimiento de cartas garantía en embarques y consulta de embarques asignados. | `routes/AgenteInicio.tsx`, `AgenteTarifas.tsx`, `AgenteGarantias.tsx`, `AgenteEmbarques.tsx`, `AgentePerfil.tsx`; `services/agenteQueries.ts`, `tarifas.ts`, `perfil.ts`; `hooks/useAgentePortal.ts`; RPCs `get_current_agente_context`, `get_agente_rutas_v2`. |
| **`portal-broker`** (`/broker/*`) | Portal para **Brokers** (`BrokerProtectedRoute`, tabla `crm_brokers` sin membresía interna): búsqueda discreta de empresas, solicitud de vinculación, alta atómica de prospectos externos (con KAM por turno bajo *advisory lock*) y consulta de comisiones. Confinado exclusivamente a RPCs `broker_*`. | `routes/BrokerInicio.tsx`, `BrokerConsultar.tsx`, `BrokerComisiones.tsx`; `services/brokerPortal.ts`; `hooks/useBrokerPortal.ts`, `useBrokerEmpresas.ts`; RPCs `broker_mis_empresas`, `broker_mis_organizaciones`, `broker_buscar_empresa`, `broker_solicitar_empresa`, `broker_alta_prospecto`, `broker_mis_solicitudes`, `broker_mis_comisiones`. |

---

### 3.5 Financiero y Fiscal

#### **`facturacion`** (`src/features/facturacion/`, `/facturacion/*`)
- **Para qué sirve**: Cockpit fiscal integral de ingresos: timbrado, cancelación y sustitución CFDI 4.0, Complementos de Pago (REP), Notas de Crédito (tipo E) con linaje por concepto, refacturación a otro receptor, cobros individuales/en lote, proformas listas, proyección/hueco de facturación y estado de cuenta.
- **Cómo funciona**: Opera con 7+ bandejas en `Facturacion.tsx`; delega el timbrado a las Edge Functions `facturapi-*` manteniendo consistencia transaccional en PostgreSQL para saldos, cobros y linaje de NC (`_nc_validar_linaje_conceptos`).
- **Piezas clave**: `routes/Facturacion.tsx`, `FacturaDetalle.tsx`; `services/facturapi.ts`, `repFacturapi.ts`, `notasCreditoFacturapi.ts`, `refacturacion.ts`, `pagos/index.ts` (`registrar_pago_factura_atomico`), `pagoClienteLote.ts` (`registrar_pago_cliente_lote`), `proformasListas.ts`, `proyeccion/`, `huecoFacturacion/`, `estadoCuenta/services/estadoCuenta.ts` (`estado_cuenta_agregados`); RPCs `duplicar_factura_para_sustitucion`, `venta_facturada_embarques` (`fetchVentaFacturadaEmbarques`), `abrir_caso_refacturacion`, `duplicar_factura_para_refacturacion`, `reasignar_pago_factura`, `cerrar_caso_refacturacion`.

#### **`cobranza`** (`src/features/cobranza/`)
- **Para qué sirve**: Envío de estados de cuenta y recordatorios de pago al cliente con validación de destinatarios autorizados.
- **Cómo funciona**: Conecta `Facturación` y `Bandejas` (`Cartera`) con las Edge Functions de correo transaccional de CxC.
- **Piezas clave**: `services/estadoCuentaService.ts` (`enviarEstadoCuentaEmail` → `cxc-estado-cuenta-enviar`), `services/recordatorioCobranzaService.ts` (`consultarDestinatarioRecordatorio` → `cxc-recordatorio-destinatario`; `enviarRecordatorioCobranza` → `cxc-recordatorio-confirmar`).

#### **`cxc`** (`src/features/cxc/`, `/cobranza/antiguedad`)
- **Para qué sirve**: Antigüedad de saldos de Cuentas por Cobrar agrupada por `(cliente, moneda)` en cubetas estándar (`vigente`, `d_1_30`, `d_31_60`, `d_61_90`, `mas_90`) con *drill-down* y exportación.
- **Piezas clave**: `routes/CxcAging.tsx`, `services/cxcAging.ts` (`fetchCxcAging` → RPC `cxc_aging_clientes`).

#### **`cxp`** (`src/features/cxp/`, `/compras/*`, con `AGENTS.md` local)
- **Para qué sirve**: Cuentas por Pagar: captura por XML CFDI o PDF internacional con IA, buzón de facturas entrantes, verificación de estatus ante el SAT, flujo de aprobación, pagos individuales/lote y programación, notas de crédito de proveedor, ajustes no monetarios (`es_ajuste`), aging y enlace con conciliación bancaria.
- **Cómo funciona**: Expone helpers compartidos vía `index.ts` (`fetchSaldosProveedorFacturas` para `tesoreria`, helpers SAT para `compras` y `DialogNuevaFacturaProveedor` para `bandejas`).
- **Piezas clave**: `routes/Cxp.tsx`, `FacturaProveedorDetalle.tsx`, `CxpAging.tsx`; `services/parseCfdi.invoke.ts` (`parse-cfdi-xml`), `parsePdfInvoice.ts` (`parse-invoice-pdf`), `facturasEntrantes.ts` (`capturar_factura_entrante`, `adjuntar-xml-entrante`), `verificarUuidSat.ts` (`verificar-uuid-sat`), `aprobacionFactura.ts` (`aprobar_factura_proveedor`), `pagosProveedor.ts` (`registrar_pago_proveedor_atomico`), `pagoProveedorLote.ts` (`registrar_pago_proveedor_lote`), `proveedorNotasCredito.ts`, `crearAjustesFacturaProveedor.ts`, `conciliacionTesoreria.ts`; RPCs `programar_pago_proveedor`, `cxp_aging_proveedores` (sobre `v_proveedor_facturas_saldo`).

#### **`anticipos-proveedor`** (`src/features/anticipos-proveedor/`)
- **Para qué sirve**: Gestión del ciclo de vida de anticipos a proveedores (registro, vinculación a embarque, aplicación a facturas abiertas, cancelación y devolución).
- **Cómo funciona**: Reutiliza las RPCs de `cxp/services/anticipos.ts` y se integra con la pestaña Costos de `Embarques` y con `CxP`.
- **Piezas clave**: `routes/AnticiposProveedor.tsx`, `services/anticiposProveedorService.ts`; RPCs `registrar_anticipo_proveedor`, `vincular_anticipo_embarque`, `aplicar_anticipo_a_factura`, `cancelar_anticipo_proveedor`, `devolver_anticipo_proveedor`.

#### **`compras`** (`src/features/compras/`, `/compras/*`)
- **Para qué sirve**: Vistas operativas y analíticas sobre CxP: facturas por aprobar, conciliación de costos de embarque vs facturas vinculadas, historial de pagos, notas de crédito y reportes de compras.
- **Piezas clave**: `routes/ComprasPorAprobar.tsx`, `ComprasConciliacion.tsx` (`services/conciliacionEmbarques.ts` cruzando `conceptos_costo` contra facturas), `ComprasPagos.tsx`, `ComprasNotasCredito.tsx`, `ComprasReportes.tsx`.

#### **`tesoreria`** (`src/features/tesoreria/`, `/tesoreria/*`)
- **Para qué sirve**: Control de cuentas bancarias, importación de estados de cuenta BBVA, conciliación contra cobros CxC y pagos CxP, traspasos entre cuentas, ejecución de pagos programados, libro de pagos y flujo de efectivo proyectado a 90 días.
- **Cómo funciona**: Centraliza la conciliación (`conciliar_movimiento_pago`) y proyecta liquidez a 90 días cruzando saldos bancarios, cobranza pendiente, CxP y `liquidaciones_comision`.
- **Piezas clave**: `routes/Tesoreria.tsx`, `TesoreriaCuentas.tsx`, `TesoreriaEstadoCuenta.tsx`, `TesoreriaConciliacion.tsx`, `TesoreriaFlujo.tsx`, `TesoreriaPagos.tsx`, `TesoreriaPagosProgramados.tsx`; `services/conciliacionImportar.ts` (`absorber_espejos_importacion`), `conciliacionVincular.ts` (`conciliar_movimiento_pago`), `conciliacion.ts` (`conciliacion_resumen`), `traspasos.ts` (`registrar_traspaso_bancario`, `cancelar_traspaso_bancario`), `ejecutarPagoProgramado.ts` (`ejecutar_pago_programado`), `flujoProyectado.ts`; RPCs `libro_pagos`, `pago_detalle`.

#### **`comisiones`** (`src/features/comisiones/`, `/comisiones`)
- **Para qué sirve**: Cálculo, consulta, reproceso y liquidación de comisiones para vendedoras/KAM y espejo para brokers externos.
- **Cómo funciona**: Lee `comisiones_devengadas` generadas a partir de pagos cobrados en `Facturación` (manteniendo el ancla interna con monto KAM en cero para cuentas de broker), genera lotes de liquidación y registra su pago (alimentando `Tesorería` y `Presupuesto`).
- **Piezas clave**: `routes/Comisiones.tsx`; `services/devengadas.ts`, `liquidaciones.ts` (`generar_liquidacion_comision`, `registrar_pago_liquidacion`, `cancelar_liquidacion_comision`), `recalculoPendiente.ts` (`reprocesar_comisiones_pendientes`).

---

### 3.6 Analítica, Control y Auditoría

| Módulo | Para qué sirve y cómo funciona | Rutas, servicios y RPCs clave |
| :--- | :--- | :--- |
| **`presupuesto`** | Catálogo de categorías, captura mensual y comparativo Presupuesto vs Real (cruzando `proveedor_facturas` menos `proveedor_notas_credito` aplicadas más `liquidaciones_comision`). Sus tabs se montan en `profit/routes/ProfitPresupuesto.tsx`. | `services/categorias.ts` (`seed_presupuesto_categorias`), `services/mensual.ts`, `services/vsReal.ts` (`fetchPresupuestoVsReal`), `TabCaptura`, `TabVsReal`, `TabCategorias`. |
| **`profit`** (`/profit/*`) | Estado de Resultados (P&L) mensual por modo de transporte en dos fuentes: `facturas` devengado y `embarques` por ETA (consumiendo `fetchVentaFacturadaEmbarques` de `facturacion` y `conceptos_costo`). Aloja también Presupuesto y Proyección. | `routes/ProfitEstadoResultados.tsx`, `ProfitPresupuesto.tsx`, `ProfitProyeccion.tsx` (reúsa `TabProyeccion` de `facturacion`); `services/estadoResultadosDevengado.ts`, `services/estadoResultados.ts`. |
| **`dashboard`** (`/dashboard`, `/inicio`) | Enruta automáticamente según `effectiveRole`: `FinanceDashboard` (contabilidad/tesorería/cobranza), `OperationalDashboard` (operación y `ProfitTable`) y `DireccionDashboard`. | `routes/Dashboard.tsx`, `finance/FinanceDashboard.tsx`, `direccion/DireccionDashboard.tsx`; RPCs `dashboard_summary`, `dashboard_details`, `direccion_totales`. |
| **`dashboardEjecutivo`** (`/dashboard-ejecutivo`) | Vista ejecutiva financiera consolidada: agrega `profit` + `presupuesto` unidireccionalmente, añade saldos bancarios, flujo, alertas e indicadores DSO/DPO/runway (con política estricta de `N/D` sin *fallback* numérico). | `routes/DashboardEjecutivoPage.tsx`, `services/agregador.ts` (`eerr_resumen_anual`, `fetchEstadoResultadosDevengadoAnual`, `fetchPresupuestoVsReal`), `services/financialAnalysis.ts` (`buildFinancialAnalysis`). |
| **`reportes`** (`/reportes/*`) | Rentabilidad por cliente, Cierre mensual (reutiliza `TabProyeccion`) y Cartera y antigüedad consolidada CxC+CxP con cortes históricos certificados de CxC. | `routes/Reportes.tsx` (`reportes_resumen`, `sidebar_alert_counts`), `CierreMensual.tsx`, `cartera/routes/ReportesCartera.tsx`, `cartera/services/cortesCxc.ts` (`consultar_corte_cxc`, `previsualizar_corte_cxc`, `certificar_corte_cxc`, `activar_historial_cxc`). |
| **`auditoria`** (`/auditoria`) | Auditoría operativa y de riesgo financiero (tabs Ejecutivo, Hallazgos y Por Regla) con snapshots históricos, revisiones, *snooze*, bitácora y explicación asistida por IA. | `routes/AuditoriaPage.tsx`, `services/reporte.ts` (`auditoria_embarques_org`, `auditoria_pendientes_count`), `snapshots.ts` (`auditoria_capturar_snapshot`), `bitacora/index.ts` (`registrar_bitacora`), `revisiones.ts`, `snooze.ts`, `explicarHallazgo.ts` (Edge Function `auditoria-explicar-hallazgo`). |

---

## 4. Backend, Edge Functions e Integraciones Externas

### 4.1 Base de Datos, Migraciones y Multi-Tenancy / RLS

- **Volumen del esquema (`src/integrations/supabase/types.ts`)**: PostgreSQL (Supabase) con ~142 tablas, 8 vistas (`costeo_tarifas_vigentes_v`, `cxp_alertas_vencimiento`, `embarques_interno_v`, `v_pagos_rep_pendientes`, `v_proforma_factura_link`, `v_proveedor_facturas_saldo`, `v_reps_historico`, `v_saldos_cuentas_bancarias`), 572 funciones/RPCs y 29 enums.
- **Migraciones**:
  - `supabase/migrations/`: 1,542 archivos SQL históricos inmutables.
  - `drizzle.config.ts`: apunta a `drizzle/schema.ts` (intencionalmente vacío) y `drizzle/migrations/` (`0000` a `0124`, con *snapshots* en `drizzle/migrations/meta/`). `drizzle/replay.json` mapea migraciones Drizzle a sus *replays* en `supabase/migrations/`.
- **Tablas de identidad y aislamiento**: `organizations`, `organization_members` (usuarios internos), `user_roles` (roles de plataforma), `client_users` (portal cliente), `agente_users` (portal agente), `crm_brokers` (portal broker, sin membresía interna) y `super_admin_org_activa`.
- **Precedencia de rol efectivo (`rol_efectivo(_user_id, _org)`)**: `organization_members.role` tiene precedencia sobre `user_roles.role`; una democión organizacional revoca permisos aunque exista rol global. Sólo `super_admin` tiene alcance de plataforma *cross-org*.
- **Separación plano plataforma / tenant (`rls_tenant_scope_ok(_org)`)**: Políticas `AS RESTRICTIVE` (ej. `drizzle/migrations/0036_cotizacion_handover_tenant_scope.sql`, `0065_brokers_tenant_scope.sql`) acotan al `super_admin` al tenant activo (`org_scope()`), devolviendo `true` para usuarios normales. Se aplica el patrón `(SELECT auth.uid())` (*initplan*, ej. `0047`, `0057`) para rendimiento en RLS.
- **Catálogos globales**: `planes`, `navieras`, `puertos`, `tipos_contenedor` y `tipos_cambio_dof` no otorgan privilegios a `anon`.

---

### 4.2 Patrones de Seguridad en RPCs y Triggers

- **`SECURITY INVOKER` vs `SECURITY DEFINER`**: Lectores sensibles (`get_user_org_ids`, `libro_pagos` en `drizzle/migrations/0090_lectores_membresias_y_libro_respetan_rls.sql`; detalle de pagos en `0091_demoras_y_pago_detalle_acceso_protegido.sql`) usan `SECURITY INVOKER` para respetar RLS. Los RPCs mutadores usan `SECURITY DEFINER` con `SET search_path = public`, `REVOKE ALL FROM PUBLIC, anon` y validación explícita de `auth.uid()`, membresía y `rls_tenant_scope_ok`.
- **Cierre de helpers internos**: Funciones internas (`calcular_comision_pago`, `_costeo_tarifa_solicitud_guard`, etc.) restringidas a `service_role` (`0046_cerrar_funciones_internas_abiertas.sql`, `0083_selected_security_internal_helpers_snapshot_writes.sql`).
- **Bitácora no falsificable (`0043_bitacora_no_falsificable.sql`)**: `INSERT` directo en `bitacora_actividad` revocado; toda escritura pasa por `registrar_bitacora` (`SECURITY DEFINER`) o triggers.
- **Integridad fiscal/financiera y concurrencia**:
  - Locks transaccionales: `FOR UPDATE` en `reservar_evento_facturapi_webhook`, `_lock_cuenta_bancaria` (`0092`) y *advisory locks* en `broker_alta_prospecto`.
  - Triggers de validación: linaje de notas de crédito (`_nc_validar_linaje_conceptos`, `0007`), seguros (`_seguro_validar_factura_proveedor`, `0012`), baja de embarque H14 (`0024`), proveedores provisionales (`0013`) y contratos ISR/RESICO (`0068`–`0082`).

---

### 4.3 Edge Functions (`supabase/functions/`) e Integraciones Externas

**Infraestructura compartida (`supabase/functions/_shared/`)**:
- `auth.ts`: `authenticate` (verifica JWT remotamente con `getUser` + *retry* 503), `checkAdminAccess`, `authorizeOrgMembership`, `authorizeOrgRole` (espejo server-side: `ROLES_EMISOR_FISCAL`, `ROLES_COBRANZA_FISCAL`, `ROLES_CONSULTA_FISCAL`, `ROLES_DESCARGA_CFDI`, `ROLES_CAPTURA_CXP`, `ROLES_ADJUNTAR_XML_ENTRANTE`, `ROLES_ESCRITURA_COTIZACIONES`, `ROLES_ALTA_FISCAL`, `ROLES_PRICING_TARIFARIO`) y `authorizePortalCliente`.
- `cors.ts`: `buildCors`/`handlePreflightStrict` con lista blanca (`librecarga.com`, `elogistix.lovable.app`, previews Lovable, `localhost`; permite `sentry-trace`, `baggage`, `x-organization-id`).
- `ratelimit.ts`: rate-limit persistente **fail-closed** (`check_ratelimit` sobre `ratelimit_buckets`, retorna `503` si falla RPC o `429` si excede).
- `cronLock.ts`: mutex con TTL (`cron_try_lock`/`cron_unlock` sobre `cron_locks`) para evitar traslapes de `pg_cron`.
- `sentry.ts`, `sentryRuntime.ts`, `scrubTelemetryData.ts`, `piiScrub.ts`: `wrapEdgeHandler` y `withCronMonitor` con *scrubbing* de PII y errores PG (`SENTRY_DSN_EDGE`).
- `timingSafe.ts`: comparación en tiempo constante (`timingSafeEqual`) para `CRON_SECRET` y webhooks, además de corte temprano por `Content-Length`.

**Grupos funcionales e integraciones externas**:

1. **Facturapi — Timbrado CFDI 4.0 (17 funciones `facturapi-*` + `rep-retry-nocturno`)**:
   - SDK `npm:facturapi@6.1.0` (`_shared/facturapiClient.ts`) con credenciales por organización y ambiente (`sandbox`/`live` en `facturapi_credenciales`, `_shared/facturapiAuth.ts`).
   - Emisión (`facturapi-emitir`, `facturapi-emitir-rep`, `facturapi-emitir-nota-credito`) con soporte ISR/RESICO (`_shared/registrarEmisionIsr.ts`, `registrarRepIsr.ts`, `registrarNotaCreditoIsr.ts`).
   - Cancelación, consulta y conciliación (`facturapi-cancelar`, `facturapi-cancelar-rep`, `facturapi-cancelar-nota-credito`, `facturapi-consultar`, `facturapi-consultar-rep`, `facturapi-reconciliar-cancelaciones` [cron 30 min], `facturapi-recuperar-claim`).
   - Descarga, envío y configuración (`facturapi-descargar`, `facturapi-descargar-zip`, `facturapi-enviar-email`, `facturapi-perfil-fiscal`, `facturapi-test-conexion`, `facturapi-verificar-webhook`).
   - `facturapi-webhook`: multi-tenant (`?org=<id>`), idempotencia con `reservar_evento_facturapi_webhook` sobre `facturapi_webhook_eventos` (`drizzle/migrations/0051`).
   - `rep-retry-nocturno`: cron diario que genera alertas en `alertas_sistema` sobre `v_pagos_rep_pendientes` (sin timbrar automáticamente).

2. **SAT — Estatus CFDI (`verificar-uuid-sat`, `verificar-sat-lote`, `verificar-sat-semanal`)**:
   - Web Service SOAP público del SAT (`https://consultaqr.facturaelectronica.sat.gob.mx/ConsultaCFDIService.svc`) vía `_shared/satConsulta.ts` y `_shared/satExpresion.ts`. `verificar-sat-semanal` corre por cron (`X-Cron-Secret`) y notifica CFDIs cancelados.

3. **Banxico / DOF — Tipos de Cambio (`tc-dof-diario`, `exchange-rates`)**:
   - API SIE de Banxico (`BANXICO_SIE_TOKEN`, series `SF43718` USD y `SF46410` EUR) vía `_shared/banxicoDof.ts` (Art. 20 CFF). `tc-dof-diario` alimenta `tipos_cambio_dof`; `exchange-rates` consulta primero la tabla local.

4. **Email Transaccional — Lovable Email + Resend**:
   - Entrega administrada con `@lovable.dev/email-js@0.6.0` + `@react-email/components` (`_shared/enviarEmailPlantilla.ts`, `_shared/transactional-email-templates/send-email.ts`) y bitácora en `email_send_log`: `enviar-factura-email`, `enviar-cotizacion-email`, `enviar-proforma-email`, `notificar-respuesta-cotizacion`, `cxc-estado-cuenta-enviar`, `cxc-recordatorio-confirmar`, `cxc-recordatorio-enviar`, `cxc-recordatorio-destinatario`, `cxc-recordatorios`, `auth-email-hook`, `handle-email-events`, `preview-transactional-email`. Validación de destinatarios en `_shared/destinatarioCliente.ts`.
   - `auditoria-weekly-digest`: utiliza `RESEND_API_KEY` (con modo *dry-run* si falta).

5. **IA (Lovable AI Gateway / Gemini) y Gmail Connector**:
   - `parse-csf` (PDF CSF), `parse-invoice-pdf` (facturas extranjeras), `parse-cfdi-xml` (sugerencia de categoría sobre XML parseado con regex en `_shared/cfdiParser.ts`) y `auditoria-explicar-hallazgo` usan `LOVABLE_API_KEY` con JWT + rate limit (`_shared/cxpGuard.ts`). `adjuntar-xml-entrante` re-parsea y valida hash SHA-256 *server-side*.
   - `extraer-tarifas-correo`: lee correos y adjuntos `.xlsx` vía conector Gmail (`GOOGLE_MAIL_API_KEY`, `connector-gateway.lovable.dev/google_mail/gmail/v1`, `gmail.readonly`).

6. **Auditoría, Telemetría, Públicos y Administración**:
   - `auditoria-snapshot-daily` (cron `X-Cron-Secret` → `auditoria_snapshots`).
   - `sentry-tunnel` (proxy público a `o4511415732404224.ingest.us.sentry.io`) y `client-error-log` (`ANON_KEY` + RPC `log_client_error_v1` + `check_ratelimit`).
   - `tracking-public` (`ANON_KEY` + `get_tracking_public` + `limitarPeticionesPublicas`).
   - `demo-access`: deshabilitado (retorna `503` previo a Auth/SQL).
   - `user-management`: CRUD consolidado de usuarios, invitaciones a portales (`invite-client`, `invite-agente`, `invite-broker`), `set-active` y `reset-password`.
   - `e2e-provision-multi-tenant` y `e2e-provision-users` (protegidos por `E2E_PROVISION_SECRET` y *allowlists*).
