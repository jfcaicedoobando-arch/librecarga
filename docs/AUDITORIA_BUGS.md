# Reporte Consolidado de Auditoría de Bugs — ERP LibreCarga

Auditoría estática (solo lectura) realizada sobre el código fuente del ERP LibreCarga respetando las decisiones arquitectónicas y de negocio documentadas en `AGENTS.md` (raíz y subdirectorios `crm`, `cotizacion`, `costeo`, `proformas`, `cxp`). Todos los hallazgos fueron contrastados contra el código real, políticas RLS y guardas de caché.

---

## 1. Resumen Ejecutivo

Se confirmaron **13 hallazgos** en total: **0 Críticos**, **1 Alto**, **7 Medios** y **5 Bajos**. Ninguno representa fuga activa de datos entre tenants en producción gracias a las políticas RLS `AS RESTRICTIVE` y a la purga de caché en cambios de organización, aunque existen brechas de defensa en profundidad, filtros de estado/vigencia incompletos y manejo de errores/autenticación mejorable.

### Tabla Resumen por Severidad y Dominio

| Severidad | Cantidad | Hallazgos por Dominio |
| :--- | :---: | :--- |
| **Crítico** | **0** | — |
| **Alto** | **1** | **Financiero / Fiscal** (`#21.1`: Hueco de Facturación sin excluir estados no contables ni paginación) |
| **Medio** | **7** | **Financiero / Fiscal** (`#21.2`), **Backend / Edge** (`#22.1`, `#22.2`), **Comercial / Operativo** (`#23.2`, `#23.3`, `#23.4`, `#23.5`) |
| **Bajo** | **5** | **Backend / Edge** (`#22.3`, `#22.4`, `#22.5`), **Comercial / Operativo** (`#23.1`), **Arquitectura Base** (`#24.1`) |
| **Total** | **13** | **1 Alto · 7 Medios · 5 Bajos** |

---

## 2. Hallazgos Detallados

### Severidad Alta (1)

#### 1. [`#21.1`] Hueco de Facturación incluye embarques no contables y carece de paginación (`facturacion`)
- **Ubicación**:
  - `src/features/facturacion/services/huecoFacturacion/fetchSources.ts:44-64` (`fetchEmbarquesParaHueco`) y `71-80` (`fetchConceptosVentaDeEmbarques`)
  - `src/features/facturacion/services/huecoFacturacion/index.ts:123-139`
- **Causa raíz**: A diferencia de `proyeccion/fetchSources.ts:41` y `profit/services/estadoResultados.ts:59`, `fetchEmbarquesParaHueco` consulta `embarques` filtrando `.is("deleted_at", null).not("eta", "is", null).gte("eta", HUECO_ETA_CORTE_ISO).lte("eta", limiteEtaIso).eq("facturado_historico", false)` sin excluir `ESTADOS_EMBARQUE_NO_CONTABLES` (`Cotización`, `Borrador`, `Cancelado`) ni seleccionar `estado` para filtrarlo en memoria. Además, ejecuta una sola consulta sin `leerPaginasPorClave` (sujeta al tope de 1,000 filas de PostgREST) y `fetchConceptosVentaDeEmbarques` pasa `ids` sin *chunking* a `.in("embarque_id", ids)`.
- **Impacto real**: Embarques cancelados, en borrador o en cotización con `eta >= 2026-04-01` y `eta <= hoy + 3 días` que tengan `conceptos_venta` aparecen en el Hueco de Facturación e inflan `totalEmbarques`, `totalMxn` y `totalUsd` en `Facturacion` y `FinanceDashboard` (`HoyKpiRow` / `CierreAdminBlock`). Con más de 1,000 embarques en la ventana, el resultado se trunca silenciosamente.
- **Corrección sugerida**: Agregar `.not("estado", "in", \`(${ESTADOS_EMBARQUE_NO_CONTABLES.join(",")})\`)` en `fetchEmbarquesParaHueco`, paginar con `leerPaginasPorClave` y usar `fetchInChunks` en `fetchConceptosVentaDeEmbarques`.

---

### Severidad Media (7)

#### 2. [`#21.2`] Botón "Reintentar" en `FinanceDashboard` no reintenta Cobranza ni CxP (`dashboard`)
- **Ubicación**: `src/features/dashboard/finance/hooks/useFinanceDashboard.ts:57-61` y `src/features/dashboard/finance/FinanceDashboard.tsx:70-79`
- **Causa raíz**: `useFinanceDashboard` agrega el error como `cobranzaQ.error ?? cxpQ.error ?? tesoreriaQ.error ?? null`, pero `refetch()` (líneas 59–61) únicamente llama a `tesoreriaQ.refetch()`, omitiendo `cobranzaQ.refetch()` y `cxpQ.refetch()`.
- **Impacto real**: Si falla `useCobranza` o `useFacturasCxP`, `FinanceDashboard` muestra `<ErrorState onRetry={dash.refetch} />`, pero pulsar "Reintentar" solo vuelve a consultar Tesorería y deja la vista bloqueada en estado de error.
- **Corrección sugerida**: Hacer que `refetch()` invoque `Promise.all([cobranzaQ.refetch(), cxpQ.refetch(), tesoreriaQ.refetch(), huecoQ.refetch(), pendientesAdminQ.refetch()])`.

#### 3. [`#22.1`] `auth.getUser()` directo sin reintentos ni manejo de `503` en funciones `facturapi-*` (`supabase/functions`)
- **Ubicación**:
  - `supabase/functions/facturapi-emitir/index.ts:98-104`
  - `supabase/functions/facturapi-cancelar/index.ts:33-38`
  - `supabase/functions/facturapi-descargar/index.ts:206-211`
  - `supabase/functions/facturapi-recuperar-claim/index.ts:194-200`
- **Causa raíz**: Estas Edge Functions no utilizan `authenticate()` de `supabase/functions/_shared/auth.ts` (que implementa `R188-AUTH-01` con reintento ante `429`/`5xx` de `/auth/v1/user` y respuesta `503` reintentable), sino que invocan `supabase.auth.getUser()` directamente y devuelven `401` ante cualquier error. Adicionalmente, pasan el cliente con el `Authorization` del usuario a `authorizeOrgRole(supabase, ...)` en lugar de `adminClient` (`service_role`, como indica `_shared/auth.ts:157`).
- **Impacto real**: Un fallo transitorio o *rate-limit* (`429`/`5xx`) en `/auth/v1/user` durante el timbrado, cancelación o descarga de CFDI devuelve `401 unauthorized`, provocando que el frontend cierre la sesión de un usuario con token válido.
- **Corrección sugerida**: Migrar el *handshake* de autenticación de estas funciones a `authenticate(req)` de `_shared/auth.ts` y pasar `auth.adminClient` a `authorizeOrgRole(...)`.

#### 4. [`#22.2`] Patrón `ILIKE` sin escapar (`%` y `_`) en búsquedas de correo en `user-management` (`supabase/functions`)
- **Ubicación**:
  - `supabase/functions/user-management/brokerHandlers.ts:21-22,71-72`
  - `supabase/functions/user-management/agenteHandlers.ts:61,99-100`
  - `supabase/functions/user-management/clientHandlers.ts:68`
- **Causa raíz**: A diferencia de `supabase/functions/user-management/reinvitacion.ts:30-32,49` (que escapa `\`, `%` y `_` con `escapeLikeLiteral()` antes de `.ilike("email", ...)`), los handlers de broker, agente y cliente pasan el correo sin escapar.
- **Impacto real**: El carácter `_` es válido en correos electrónicos (ej. `juan_perez@empresa.com`) y en SQL `ILIKE` actúa como comodín de un carácter. Esto puede generar falsos positivos en la detección de duplicados (`cuentaExistente` en `handleInviteBroker`) o hacer que `.maybeSingle()` coincida con otro usuario o falle.
- **Corrección sugerida**: Extraer `escapeLikeLiteral` de `reinvitacion.ts` a un helper compartido y aplicarlo en todas las consultas `.ilike("email", ...)` de `brokerHandlers.ts`, `agenteHandlers.ts` y `clientHandlers.ts`.

#### 5. [`#23.2`] Tarifas de Pricing (`crm`): exclusión de vigencias abiertas (`NULL`) y omisión de `organizationId` en query/queryKey
- **Ubicación**:
  - `src/features/crm/services/pricing/tarifasParaPricing.ts:20-31` (`listarTarifasParaPricing`)
  - `src/features/crm/hooks/usePricingCrm.ts:31-33` (`useTarifasPricing`)
  - `src/features/crm/queryKeys.performance.ts:12` (`crmPricingKeys.tarifas`)
- **Causa raíz**: `listarTarifasParaPricing` aplica `.lte("vigente_desde", hoy).gte("vigente_hasta", hoy)`, lo que en SQL descarta filas válidas con `vigente_hasta IS NULL` (`src/integrations/supabase/types.ts:2178` define `vigente_hasta` como `string | null`). Asimismo, omite `.eq("organization_id", organizationId)` y `crmPricingKeys.tarifas` no incluye `organizationId`.
- **Mitigación existente**: La parte multi-tenant y de caché *stale* en `super_admin` está mitigada en producción porque `costeo_tarifas` cuenta con política RLS `AS RESTRICTIVE` usando `rls_tenant_scope_ok(organization_id)` (`drizzle/migrations/0123_correcciones_auditoria_integral.sql:2823`) y `useSuperAdminOrgs.ts:59-60` remueve todas las queries no-`auth` al cambiar de tenant.
- **Impacto real**: Oculta tarifas vigentes con fecha fin abierta (`vigente_hasta IS NULL`) al armar opciones en Pricing, y deja una brecha de defensa en profundidad en la capa cliente.
- **Corrección sugerida**: Parametrizar `useTarifasPricing(organizationId, enabled)`, `crmPricingKeys.tarifas(organizationId)` y `listarTarifasParaPricing(organizationId)` con `.eq("organization_id", organizationId)` y usar `.or(\`vigente_desde.is.null,vigente_desde.lte.${hoy}\`)` y `.or(\`vigente_hasta.is.null,vigente_hasta.gte.${hoy}\`)`.

#### 6. [`#23.3`] Errores de red/RLS silenciados como "0 tarifas" en Portal del Agente (`portal-agente`)
- **Ubicación**: `src/features/portal-agente/services/tarifas.ts:75-94` (`fetchAgenteTarifas`) y `src/features/portal-agente/routes/AgenteInicio.tsx:23,27,52-60`
- **Causa raíz**: `fetchAgenteTarifas()` utiliza `unwrapOr(..., [])`, convirtiendo cualquier error de red o RLS en un arreglo vacío `[]`. Esto impide que `AgenteInicio.tsx` active `consultaTarifas.isError` para mostrar `"—"` y el componente de reintento `ErrorStateInline`.
- **Impacto real**: Ante un fallo de red o sesión expirada, el portal muestra `0` tarifas vigentes/borradores/por vencer como si fuera el estado real, sin opción de reintentar.
- **Corrección sugerida**: Reemplazar `unwrapOr(..., [])` por `unwrap(...)` en `fetchAgenteTarifas()`, consistente con `fetchAgenteEmbarques()` y `portal/services/queries.ts`.

#### 7. [`#23.4`] Comparación de ETD vencida en UTC en vez de fecha de negocio México (`embarques`)
- **Ubicación**: `src/features/embarques/domain/salidaPendiente.ts:2-11` (`esSalidaPendienteDeConfirmar`, línea `10`)
- **Causa raíz**: La línea 10 evalúa `etd < ahora.toISOString().slice(0, 10)`. En horario de México (UTC-6), a partir de las 18:00 locales la fecha UTC ya corresponde al día siguiente.
- **Impacto real**: Embarques en estado `"Confirmado"` con ETD igual al día de hoy disparan la alerta de salida pendiente 6 horas antes de que termine el día operativo en México.
- **Corrección sugerida**: Comparar contra `hoyMx(ahora)` (de `@/lib/date/mx`) en lugar de `ahora.toISOString().slice(0, 10)`.

#### 8. [`#23.5`] Filtro "Vigentes hoy" y sugerencias aéreas/terrestres excluyen tarifas con `vigente_hasta IS NULL` (`costeo`, `crm`)
- **Ubicación**:
  - `src/features/costeo/services/tarifas/queries.ts:62` (`fetchCosteoTarifas`)
  - `src/features/crm/services/pricing/tarifasAereasSugeridas.ts:30`
  - `src/features/crm/services/pricing/tarifasTerrestresSugeridas.ts:44`
- **Causa raíz**: Aplican `.lte("vigente_desde", hoy).gte("vigente_hasta", hoy)` sobre columnas donde `vigente_hasta` es `string | null` (`types.ts:2177-2178`), descartando tarifas con vigencia abierta (a diferencia de `tarifarioService.ts:79` y `vigenciaTarifa.ts:104`).
- **Impacto real**: Tarifas válidas con `vigente_hasta IS NULL` aparecen en `/costeo/tarifario` pero desaparecen del catálogo filtrado por "Vigentes hoy" y de las sugerencias aéreas y terrestres en Pricing.
- **Corrección sugerida**: Reemplazar por `.or(\`vigente_desde.is.null,vigente_desde.lte.${hoy}\`)` y `.or(\`vigente_hasta.is.null,vigente_hasta.gte.${hoy}\`)`.

---

### Severidad Baja (5)

#### 9. [`#23.1`] Falta `organization_id` en query y `queryKey` de Tarifario (`costeo`) *(Degradado de Alto a Bajo)*
- **Ubicación**:
  - `src/features/costeo/services/tarifarioService.ts:73-88` (`listarTarifasTarifario`)
  - `src/features/costeo/tarifario/TarifasBaseTab.tsx:89-92`
  - `src/features/costeo/queryKeys.ts:11-14`
- **Causa raíz**: `listarTarifasTarifario(filtro, hoy)` consulta `costeo_tarifas` sin `.eq("organization_id", organizationId)` y `TarifasBaseTab` usa `costeo.tarifario.tarifas(filtro, hoy)` sin incluir `organizationId` en la `queryKey` (a diferencia de `CargosTab` en `CosteoTarifario.tsx:28`).
- **Mitigación existente**: No hay fuga multi-tenant ni caché *stale* en `super_admin` porque `costeo_tarifas` tiene política RLS `AS RESTRICTIVE` con `rls_tenant_scope_ok(organization_id)` (`drizzle/migrations/0123_correcciones_auditoria_integral.sql:2823`) y `useSuperAdminOrgs.ts:59-60` remueve todas las queries no-`auth` al cambiar de tenant. Queda únicamente como brecha de defensa en profundidad.
- **Corrección sugerida**: Pasar `organizationId` desde `CosteoTarifario.tsx` a `TarifasBaseTab` → `listarTarifasTarifario(organizationId, filtro, hoy)` e incluir `organizationId` en `costeo.tarifario.tarifas`.

#### 10. [`#22.3`] Error engañoso `LC_CONCILIACION_CONCURRENTE` ante fallo de autorización (`drizzle/migrations`)
- **Ubicación**: `drizzle/migrations/0123_correcciones_auditoria_integral.sql:1259-1271` (actualiza `0122_arquitectura_captura_conciliacion_portal.sql:19-32`)
- **Causa raíz**: En `conciliar_movimiento_pago`, el `UPDATE ... WHERE` combina las condiciones de estado (`deleted_at IS NULL AND estado_conciliacion = 'Pendiente'`) con las de tenant y rol (`rls_tenant_scope_ok`, `org_scope()`, `has_any_role_in_org_exact`). Cuando `NOT FOUND`, siempre lanza `LC_CONCILIACION_CONCURRENTE`.
- **Impacto real**: Un usuario sin permisos o fuera del tenant recibe un error de conflicto de concurrencia en lugar de `42501` / error de autorización.
- **Corrección sugerida**: Validar `org_scope()` y `has_any_role_in_org_exact(...)` antes del `UPDATE` (lanzando `ERRCODE = '42501'`) y reservar `NOT FOUND` exclusivamente para estado/concurrencia.

#### 11. [`#22.4`] `cxc-recordatorios` omite filtro de tenant para `super_admin` sin `organization_id` (`supabase/functions`)
- **Ubicación**: `supabase/functions/cxc-recordatorios/index.ts:71,84`
- **Causa raíz**: `effectiveOrgId = isGlobalAdmin ? body.organization_id : callerOrgId`. Si un `super_admin` invoca el endpoint sin `body.organization_id`, `effectiveOrgId` queda `undefined` y la consulta a `facturas` con `adminClient` corre sin `.eq("organization_id", ...)` hasta `limit(5000)`.
- **Impacto real**: Mezcla facturas de distintas organizaciones en los buckets `T-3`/`T+7`/`T+15` cuando un `super_admin` invoca el stub sin especificar organización.
- **Corrección sugerida**: Exigir `organization_id` explícito en el body o resolverlo desde `super_admin_org_activa` / `callerOrgId` antes de consultar `facturas`.

#### 12. [`#22.5`] Parser CFDI XML solo acepta atributos con comillas dobles (`supabase/functions/_shared`)
- **Ubicación**: `supabase/functions/_shared/cfdiParser.ts:54`
- **Causa raíz**: `ATTR = (name: string) => new RegExp(\`\\b${name}\\s*=\\s*"([^"]*)"\`, "i")` únicamente captura valores entre comillas dobles (`"..."`), aunque la especificación XML admite comillas simples (`'...'`).
- **Impacto real**: Si algún PAC o proveedor emite un CFDI 4.0 con atributos en comillas simples, `attr()` devuelve `""` silenciosamente y falla la extracción de RFC/UUID/totales.
- **Corrección sugerida**: Soportar `"([^"]*)"|'([^']*)'` en `ATTR` (o migrar a un parser DOM como indica el `TODO` en la línea 92).

#### 13. [`#24.1`] Precedencia de rol divergente en `signInWithEmail` vs `AuthContext` (`auth`)
- **Ubicación**: `src/features/auth/services/credenciales.ts:42-44` (línea `43`) vs `src/lib/contexts/AuthContext.tsx:73-76`
- **Causa raíz**: `signInWithEmail` resuelve `role = ctx?.role ?? ctx?.orgRole ?? null` priorizando `ctx.role`, mientras `AuthContext` calcula `effectiveRole` priorizando `orgRoleSeguro ?? profile.role` (salvo `profile.role === "super_admin"` e ignorando `orgRole === "super_admin"`).
- **Impacto real**: Muy bajo/teórico. Para roles internos distintos, `resolveLandingRoute` igual aterriza en `/inicio` y `isDeepLinkPermitido` permite las mismas rutas internas; solo divergiría ante un caso bloqueado por constraints de BD y `ProtectedRoute`.
- **Corrección sugerida**: Extraer y reutilizar un helper puro compartido para calcular `effectiveRole` en ambos lugares.

---

## 3. Áreas Auditadas Sin Hallazgos Críticos ni Altos

- **Arquitectura Base (`src/App.tsx`, `src/routes/`, `src/lib/`, `src/services/`, `src/pdf/`, `src/hooks/`, `admin`, `configuracion`, `onboarding`, `notificaciones`, `search`)**:
  - `AuthProvider` purga `queryClient`, borradores, almacenamiento de sesión y caché persistente al cerrar sesión o cambiar de usuario; `useSuperAdminOrgs` cancela y remueve queries no-`auth` y revoca `authOperationScope` al cambiar de tenant.
  - `subscribeNotificaciones`, `useDiaNegocio`, `useDirtyGuard` y `GlobalSearch` (`requestIdRef`) limpian correctamente suscripciones, listeners y previenen *race conditions*.
  - `descargarPdf.ts` y `emisorPdf.ts` validan `captureAuthOperationScope()` antes y después de operaciones asíncronas.
- **Financiero, Contable y Auditoría (`cxc`, `cxp`, `cobranza`, `anticipos-proveedor`, `tesoreria`, `comisiones`, `compras`, `presupuesto`, `profit`, `dashboardEjecutivo`, `reportes`, `auditoria`)**:
  - Conversión de moneda, redondeo (`Decimal` / `roundMoney`) y zona horaria CDMX/UTC manejados explícitamente sin *fallback* 1:1.
  - Pagos en lote (`pagoClienteLote.ts`, `pagoProveedorLote.ts`) y conciliación (`useAutoConciliarExactos.ts`, `sugerirCandidatos.ts`) validan moneda de cuenta, cuadre exacto y comportamiento *fail-closed*.
- **Comercial, Operativo y Portales (`cotizacion`, `proformas`, `operaciones`, `expediente`, `bandejas`, `catalogos`, `cliente`, `proveedor`, `portal`, `portal-broker`)**:
  - Sin hallazgos adicionales de cálculo, transiciones de estado o aislamiento fuera de los guards existentes y decisiones documentadas en `AGENTS.md`.
