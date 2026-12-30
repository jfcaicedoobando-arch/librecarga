/**
 * Q-11 (remanente) — Matriz rol→ruta como fuente única.
 *
 * Antes, los sets de roles vivían duplicados/dispersos entre
 * `appRoutes.tsx` (guards) y `sidebarRoleBuilders.ts` (menú), lo que
 * permitía que ambos se desincronizaran. Este módulo centraliza, por ruta
 * base, qué roles tienen acceso. `appRoutes.tsx` lo usa para los guards y
 * el sidebar lo usa (vía `hasRouteAccess`) para no listar ítems muertos.
 */
import type { AppRole } from "@/types/appRole";
import { APROBAR_FACTURA_PROVEEDOR } from "./permissionMatrix.finanzas";
import {
  INICIO_ROLES, OPERACIONES_ROLES, DASHBOARD_DIRECCION_ROLES, EMBARQUES_ROLES, FACTURACION_ROLES, PROFORMAS_READ_ROLES,
  COMPRAS_HUB_ROLES, COMPRAS_POR_CAPTURAR_ROLES, COMPRAS_READ_ROLES, COMPRAS_POR_PAGAR_ROLES, FINANCE_READ_ROLES,
  PROVEEDORES_ROLES, COMPRAS_AGING_ROLES, CARTERA_ROLES, TESORERIA_READ_ROLES, COMISIONES_ROLES, COSTEO_ROLES,
  PROFIT_READ_ROLES, CLIENTES_ROLES, COTIZACIONES_ROLES, REPORTES_ROLES, CRM_ROLES, BITACORA_ROLES, SENTRY_ROLES,
  PAPELERA_ROLES, IDEMPOTENCIA_ROLES, AUDITORIA_ROLES, AUDITORIA_EXCLUDED_ROLES, USUARIOS_ROLES, CONFIGURACION_ROLES,
  RUTAS_LIBRES, PREFIJOS_PLATAFORMA, INTEGRACIONES_EMPRESA_ROLES, INTEGRACIONES_EMPRESA_EXCLUIDOS,
} from "./roleRouteSets";

export * from "./roleRouteSets";

/**
 * Mapa `ruta → roles permitidos`. Toda ruta con datos de negocio debe estar
 * listada aquí; `hasRouteAccess` deniega lo no listado (M11).
 *
 * Paso 13 de la auditoría: esta es la ÚNICA decisión ruta→roles. El router
 * (`appRoutes.tsx`) ya no declara arrays de roles: pasa la clave de ruta a
 * `guarded(...)`, que resuelve la política con `getRouteRoles`. Por eso también
 * se listan las rutas dinámicas (`/embarques/:id`, etc.) con su política exacta.
 */
const MATRIX = {
  "/inicio": INICIO_ROLES,
  "/operaciones": OPERACIONES_ROLES,
  "/dashboard": DASHBOARD_DIRECCION_ROLES,
  "/embarques": EMBARQUES_ROLES,
  "/embarques/nuevo": EMBARQUES_ROLES,
  "/embarques/demoras": USUARIOS_ROLES,
  "/facturacion": FACTURACION_ROLES,
  "/facturacion/por-emitir": FACTURACION_ROLES,
  "/proformas": PROFORMAS_READ_ROLES,
  "/compras": COMPRAS_HUB_ROLES,
  "/compras/por-capturar": COMPRAS_POR_CAPTURAR_ROLES,
  "/compras/buzon": COMPRAS_POR_CAPTURAR_ROLES,
  "/compras/por-aprobar": APROBAR_FACTURA_PROVEEDOR,
  "/compras/por-pagar": COMPRAS_POR_PAGAR_ROLES,
  "/compras/anticipos": COMPRAS_READ_ROLES,
  "/compras/facturas": FINANCE_READ_ROLES,
  "/compras/pagos": FINANCE_READ_ROLES,
  "/compras/notas-credito": FINANCE_READ_ROLES,
  "/compras/proveedores": PROVEEDORES_ROLES,
  "/compras/aging": COMPRAS_AGING_ROLES,
  "/compras/reportes": FINANCE_READ_ROLES,
  "/compras/conciliacion": COMPRAS_READ_ROLES,
  "/cobranza": CARTERA_ROLES,
  // Alias legacy: redirige a /cobranza (UX-02).
  "/cartera": CARTERA_ROLES,
  "/cobranza/aging": CARTERA_ROLES,
  "/tesoreria": TESORERIA_READ_ROLES,
  "/tesoreria/cuentas": TESORERIA_READ_ROLES,
  "/tesoreria/conciliacion": TESORERIA_READ_ROLES,
  "/tesoreria/estado-cuenta": TESORERIA_READ_ROLES,
  "/tesoreria/pagos": TESORERIA_READ_ROLES,
  "/tesoreria/flujo": TESORERIA_READ_ROLES,
  "/tesoreria/pagos-programados": TESORERIA_READ_ROLES,
  "/comisiones": COMISIONES_ROLES,
  "/costeo": COSTEO_ROLES,
  "/costeo/tarifas": COSTEO_ROLES,
  "/costeo/buscar": COSTEO_ROLES,
  "/costeo/rutas": COSTEO_ROLES,
  "/costeo/agentes": COSTEO_ROLES,
  "/costeo/agentes-aduanales": COSTEO_ROLES,
  "/costeo/navieras": COSTEO_ROLES,
  "/costeo/demoras-venta": COSTEO_ROLES,
  "/costeo/tarifario": COSTEO_ROLES,
  "/costeo/solicitudes": COSTEO_ROLES,
  "/profit": PROFIT_READ_ROLES,
  "/profit/dashboard": PROFIT_READ_ROLES,
  "/profit/proyeccion": PROFIT_READ_ROLES,
  "/profit/estado-resultados": PROFIT_READ_ROLES,
  "/profit/presupuesto": PROFIT_READ_ROLES,
  "/clientes": CLIENTES_ROLES,
  "/cotizaciones": COTIZACIONES_ROLES,
  "/cotizaciones/nueva": COTIZACIONES_ROLES,
  "/cotizaciones/nueva/tarifario": COTIZACIONES_ROLES,
  "/cotizaciones/plantillas": COTIZACIONES_ROLES,
  "/reportes/rentabilidad": REPORTES_ROLES,
  "/reportes/cierre-mensual": REPORTES_ROLES,
  "/contabilidad/librepaq": ["admin","admin_org","contador"],
  "/reportes/cartera": REPORTES_ROLES,
  "/crm": CRM_ROLES,
  "/bitacora": BITACORA_ROLES,
  "/sentry": SENTRY_ROLES,
  "/papelera": PAPELERA_ROLES,
  "/idempotencia": IDEMPOTENCIA_ROLES,
  "/auditoria": AUDITORIA_ROLES,
  "/usuarios": USUARIOS_ROLES,
  "/configuracion": CONFIGURACION_ROLES,
  "/configuracion/integraciones": INTEGRACIONES_EMPRESA_ROLES,
  "/configuracion/integraciones/mcp": INTEGRACIONES_EMPRESA_ROLES,
  // Alias legacy que sólo redirigen a su ruta nueva; heredan los mismos roles.
  "/cxp": COMPRAS_HUB_ROLES,
  "/cxp/por-capturar": COMPRAS_POR_CAPTURAR_ROLES,
  "/cxp/por-pagar": COMPRAS_POR_PAGAR_ROLES,
  "/proveedores": PROVEEDORES_ROLES,
  "/rentabilidad": REPORTES_ROLES,
  "/reportes": REPORTES_ROLES,
  "/sistema/bitacora": BITACORA_ROLES,
  // Rutas dinámicas (detalle/edición). Política idéntica a la de su listado,
  // copiada tal cual estaba en los guards de `appRoutes.tsx`.
  "/embarques/:id": EMBARQUES_ROLES,
  "/embarques/:id/editar": EMBARQUES_ROLES,
  "/facturacion/:id": FACTURACION_ROLES,
  "/proformas/:id": PROFORMAS_READ_ROLES,
  "/compras/facturas/:id": FINANCE_READ_ROLES,
  "/compras/proveedores/:id": PROVEEDORES_ROLES,
  "/proveedores/:id": PROVEEDORES_ROLES,
  "/clientes/:id": CLIENTES_ROLES,
  "/clientes/:clienteId/estado-de-cuenta": FINANCE_READ_ROLES,
  "/cotizaciones/:id": COTIZACIONES_ROLES,
  "/cotizaciones/:id/editar": COTIZACIONES_ROLES,
  // Preview de PDF: sólo se monta en dev, pero su guard necesita clave tipada.
  "/dev/pdf-preview/cotizacion/:id": COTIZACIONES_ROLES,
} satisfies Record<string, readonly AppRole[]>;

/** Clave canónica de acceso: cada ruta declarada en la matriz. */
export type RouteAccessKey = keyof typeof MATRIX;

export const ROLE_ROUTE_MATRIX: Readonly<Record<RouteAccessKey, readonly AppRole[]>> =
  Object.freeze(MATRIX);

// Roles bloqueados aun si satisfacen la jerarquía de ProtectedRoute.
const SIN_AUX: readonly AppRole[] = ["auxiliar_contable"];
const EXCLUDED_BY_ROUTE: Partial<Record<RouteAccessKey, readonly AppRole[]>> = Object.freeze({
  "/contabilidad/librepaq": INTEGRACIONES_EMPRESA_EXCLUIDOS, "/auditoria": AUDITORIA_EXCLUDED_ROLES,
  "/configuracion/integraciones": INTEGRACIONES_EMPRESA_EXCLUIDOS, "/configuracion/integraciones/mcp": INTEGRACIONES_EMPRESA_EXCLUIDOS,
  "/embarques": ["vendedor"], "/embarques/nuevo": ["vendedor"], "/embarques/:id": ["vendedor"], "/embarques/:id/editar": ["vendedor"],
  "/compras/por-aprobar": SIN_AUX, "/compras/por-pagar": SIN_AUX, "/cxp/por-pagar": SIN_AUX, "/facturacion": SIN_AUX,
  "/facturacion/por-emitir": SIN_AUX, "/facturacion/:id": SIN_AUX, "/tesoreria": SIN_AUX, "/tesoreria/cuentas": SIN_AUX,
  "/tesoreria/conciliacion": SIN_AUX, "/tesoreria/estado-cuenta": SIN_AUX, "/tesoreria/pagos": SIN_AUX, "/tesoreria/flujo": SIN_AUX,
  "/tesoreria/pagos-programados": SIN_AUX, "/cobranza": SIN_AUX, "/cartera": SIN_AUX, "/cobranza/aging": SIN_AUX,
  "/comisiones": SIN_AUX, "/profit": SIN_AUX, "/profit/dashboard": SIN_AUX, "/profit/proyeccion": SIN_AUX,
  "/profit/estado-resultados": SIN_AUX, "/profit/presupuesto": SIN_AUX, "/reportes": SIN_AUX, "/reportes/rentabilidad": SIN_AUX,
  "/reportes/cierre-mensual": SIN_AUX, "/reportes/cartera": SIN_AUX, "/rentabilidad": SIN_AUX, "/bitacora": SIN_AUX,
  "/sistema/bitacora": SIN_AUX, "/configuracion": SIN_AUX,
});

/** Política canónica de una ruta declarada (tipada: no admite claves nuevas). */
export function getRouteRoles(path: RouteAccessKey): readonly AppRole[] {
  return ROLE_ROUTE_MATRIX[path];
}

/** Roles explícitamente excluidos en el guard de ruta, si existen. */
export function getRouteExcludedRoles(path: RouteAccessKey): readonly AppRole[] | undefined {
  return EXCLUDED_BY_ROUTE[path];
}

/** Búsqueda por string arbitrario (URL real); `undefined` si no está declarada. */
const MATRIX_LOOKUP = new Map<string, readonly AppRole[]>(Object.entries(ROLE_ROUTE_MATRIX));
const DYNAMIC_ROUTES = Object.entries(ROLE_ROUTE_MATRIX)
  .filter(([pattern]) => pattern.includes(":"))
  .map(([pattern, roles]) => ({
    key: pattern as RouteAccessKey,
    segments: pattern.split("/"),
    roles,
  }));

function resolveRoutePolicy(path: string): { key: RouteAccessKey; roles: readonly AppRole[] } | null {
  const exact = MATRIX_LOOKUP.get(path);
  if (exact) return { key: path as RouteAccessKey, roles: exact };
  const parts = path.split("/");
  const match = DYNAMIC_ROUTES.find(
    (r) => r.segments.length === parts.length && r.segments.every((s, i) => (s[0] === ":" ? Boolean(parts[i]) : s === parts[i])),
  );
  return match ? { key: match.key, roles: match.roles } : null;
}

function basePath(url: string): string {
  return url.split("?")[0] ?? url;
}

/**
 * ¿El rol tiene acceso a la ruta? Fail-closed (M11): si la ruta no está en la
 * matriz y no es una ruta libre, se deniega el acceso.
 *
 * Nota (paso 13): esta comparación es `includes` EXACTO, más estricta que la
 * jerarquía de `anyRoleSatisfies` que aplica `ProtectedRoute`. La diferencia es
 * real (ver `roleRouteMatrix.semantica.test.ts`), así que NO se alinea aquí:
 * cambiarla ampliaría accesos visibles en el sidebar/búsqueda.
 */
export function hasRouteAccess(role: AppRole | null | undefined, url: string): boolean {
  const path = basePath(url);
  if (PREFIJOS_PLATAFORMA.some((p) => path === p || path.startsWith(`${p}/`))) return role === "super_admin";
  const policy = resolveRoutePolicy(path);
  if (!policy) return RUTAS_LIBRES.includes(path);
  if (!role) return false;
  if (EXCLUDED_BY_ROUTE[policy.key]?.includes(role)) return false;
  return policy.roles.includes(role);
}
