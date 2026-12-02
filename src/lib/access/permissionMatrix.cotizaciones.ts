/**
 * Capacidades del ciclo Cotización → Cliente → Embarque (datos puros).
 *
 * Extraído de `permissionMatrix.ts` (Power of 10: ≤200 líneas). Cada lista es
 * espejo EXACTO de una RPC/policy de la base: al cambiar una lista aquí hay que
 * cambiar también la función indicada, o la UI mostrará acciones que el backend
 * rechaza con 42501.
 */
import type { AppRole } from "@/types/appRole";

/**
 * P0 — Roles que pueden DAR DE ALTA clientes (alta manual, importación CSV y
 * conversión Prospecto → Cliente). Espejo EXACTO del `has_any_role_in_org` de
 * `public.convertir_prospecto_a_cliente_rpc`: administración/dirección,
 * operación y contabilidad. Ventas, pricing, tesorería y cobranza NO dan de
 * alta clientes.
 */
export const ALTA_CLIENTES: readonly AppRole[] = [
  "super_admin",
  "admin_org",
  "admin",
  "gerente_operaciones",
  "operador",
  "contador",
  "auxiliar_contable",
];

/**
 * Roles que pueden ACEPTAR/RECHAZAR una cotización. Espejo EXACTO de
 * `public.aceptar_cotizacion_version`: administración/dirección + comercial y
 * operación. Finanzas (contador, tesorero, cobranza) NO acepta cotizaciones.
 */
export const ACEPTAR_COTIZACION: readonly AppRole[] = [
  "super_admin",
  "admin_org",
  "admin",
  "gerente_comercial",
  "vendedor",
  "operador",
  "gerente_operaciones",
];

/**
 * Roles que pueden generar el embarque borrador desde una cotización. Espejo
 * EXACTO de `public.crear_embarque_borrador_core`: super admin, administración
 * de la empresa (`admin_org` y el rol legado `admin`) y operación
 * (`gerente_operaciones`, `coordinador_logistico`, `operador`).
 */
export const CREAR_EMBARQUE_BORRADOR: readonly AppRole[] = [
  "super_admin",
  "admin_org",
  "admin",
  "gerente_operaciones",
  "coordinador_logistico",
  "operador",
];

/**
 * v13.823.350 — Roles que pueden DUPLICAR una cotización. Espejo EXACTO de
 * `public.duplicar_cotizacion(uuid)`: `admin`, `operador` y
 * `ejecutivo_pricing`. Ventas (vendedor, gerente comercial, customer service)
 * puede crear y editar cotizaciones, pero la RPC rechaza duplicar con 42501.
 * Al ampliar la RPC hay que ampliar esta lista.
 */
export const DUPLICAR_COTIZACION: readonly AppRole[] = [
  // v13.823.351 — `has_role` resuelve la jerarquía: `admin` incluye admin_org y
  // super_admin; `operador` incluye gerente_operaciones y coordinador_logistico.
  "super_admin",
  "admin_org",
  "admin",
  "gerente_operaciones",
  "coordinador_logistico",
  "operador",
  "ejecutivo_pricing",
];

/**
 * v13.823.351 — Roles APROBADORES del flujo comercial: resolver la
 * re-aprobación de tarifa (`public.resolver_reaprobacion_tarifa`) y re-cotizar
 * (`public.recotizar_cotizacion`). Espejo EXACTO de
 * `public.puede_aprobar_tarifa_cotizacion` (has_role admin / vendedor /
 * ejecutivo_pricing, con su jerarquía).
 */
export const APROBAR_TARIFA_COTIZACION: readonly AppRole[] = [
  "super_admin",
  "admin_org",
  "admin",
  "gerente_comercial",
  "vendedor",
  "ejecutivo_pricing",
];

/**
 * v13.823.350 — Roles que pueden ELIMINAR (soft delete) una cotización. Espejo
 * EXACTO del guard de `public.soft_delete_record`: `super_admin`, `admin` y
 * `operador`.
 */
export const ELIMINAR_COTIZACION: readonly AppRole[] = [
  // v13.823.351 — jerarquía de `has_role`: `admin` incluye admin_org;
  // `operador` incluye gerente_operaciones y coordinador_logistico.
  "super_admin",
  "admin_org",
  "admin",
  "gerente_operaciones",
  "coordinador_logistico",
  "operador",
];
