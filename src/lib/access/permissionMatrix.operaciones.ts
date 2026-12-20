/**
 * Capacidades operativas y comerciales por rol (datos puros, sin React).
 */
import type { AppRole } from "@/types/appRole";

/** Roles con escritura en documentos_embarque según su política RLS. */
export const EDITAR_DOCUMENTOS_EMBARQUE: readonly AppRole[] = [
  "super_admin", "admin_org", "admin", "operador", "coordinador_logistico", "gerente_operaciones",
];

/** Espejo exacto de RLS `Tenant write auditoria_revisiones`. */
export const EDITAR_AUDITORIA_REVISIONES: readonly AppRole[] = [
  "super_admin", "admin", "admin_org", "operador", "gerente_operaciones", "coordinador_logistico",
];

/** Espejo exacto de RLS de edición del directorio comercial (clientes/proveedores). */
export const EDITAR_DIRECTORIO_COMERCIAL: readonly AppRole[] = [
  "super_admin",
  "admin_org",
  "admin",
  "operador",
  "coordinador_logistico",
  "ejecutivo_pricing",
  "gerente_operaciones",
  "contador",
  "auxiliar_contable",
];

export const COTIZAR_SIN_DESGLOSE: readonly AppRole[] = [
  "super_admin",
  "admin_org",
  "admin",
  "gerente_operaciones",
];

// v13.303.26 — eliminado `CREAR_EMBARQUE_LIBRE`: la política tarifa-first no admite
// excepciones, todo embarque nuevo nace de una cotización aceptada.

export const OVERRIDE_TARIFA_PRICING: readonly AppRole[] = [
  "super_admin",
  "admin_org",
  "admin",
  "gerente_comercial",
];

// v13.106.4 — El cierre de embarques pasa de finanzas a operaciones.
export const CERRAR_EMBARQUE: readonly AppRole[] = [
  "super_admin",
  "admin_org",
  "admin",
  "gerente_operaciones",
  "coordinador_logistico",
];

// v13.118.0 — Handoff cotización → embarque (Vendedor confirma con cliente y
// pasa el balón al Coordinador Logístico para ejecutar).
export const HANDOFF_COTIZACION: readonly AppRole[] = [
  "super_admin",
  "admin_org",
  "admin",
  "gerente_comercial",
  "gerente_operaciones",
  "coordinador_logistico",
  "vendedor",
];

// v13.145.8 — Aceptar/Rechazar proforma manualmente (cuando el cliente
// confirma por WhatsApp/llamada/email) queda limitado a admins y gerentes.
export const RESPONDER_PROFORMA_MANUAL: readonly AppRole[] = [
  "super_admin",
  "admin_org",
  "admin",
  "gerente_comercial",
  "gerente_operaciones",
];

// FIX C1 (S5-01) — Espejo UI del guard SQL de `eliminar_embarque_completo`:
// super_admin o admin/operador (jerarquía `has_role`) de la misma organización.
export const ELIMINAR_EMBARQUE: readonly AppRole[] = [
  "super_admin",
  "admin_org",
  "admin",
  "gerente_operaciones",
  "coordinador_logistico",
  "operador",
  "ejecutivo_pricing",
];

/**
 * v13.489.0 — Segregación de funciones en el buzón de facturas de proveedor del
 * embarque (tab Costos): operaciones entrega los PDF/XML del agente y
 * contabilidad los captura después en CxP. Espejo de la política RLS
 * "Operaciones sube facturas entrantes" de `embarque_facturas_entrantes`, que
 * ya no acepta a contador ni a auxiliar contable.
 */
export const SUBIR_FACTURA_ENTRANTE_EMBARQUE: readonly AppRole[] = [
  "super_admin",
  "admin_org",
  "admin",
  "operador",
  "coordinador_logistico",
  "gerente_operaciones",
];

/**
 * RNF-08 (Ola 11) — Adjuntar el XML faltante a un documento ya subido al buzón.
 * El plan de permisos contables lo conserva para contabilidad, así que la
 * capacidad es la unión de quien sube (operaciones) y quien captura
 * (contabilidad). Espejo de la RPC `adjuntar_xml_factura_entrante`.
 */
export const ADJUNTAR_XML_FACTURA_ENTRANTE: readonly AppRole[] = [
  "super_admin",
  "admin_org",
  "admin",
  "operador",
  "coordinador_logistico",
  "gerente_operaciones",
  "contador",
  "auxiliar_contable",
];

/**
 * v13.624.0 — Cambiar la política de autorización del cliente
 * (`requiere_autorizacion_cotizacion` / `requiere_autorizacion_proforma`).
 * Es una decisión comercial/administrativa: no la toma operación ni captura.
 */
export const CONFIGURAR_AUTORIZACION_CLIENTE: readonly AppRole[] = [
  "super_admin",
  "admin_org",
  "admin",
  "gerente_comercial",
];

/**
 * B1 (v13.823.395) — EDITAR costos y pricing del embarque (paso 3 del wizard
 * de edición y el botón «Cargar costos» del tab Costos).
 *
 * Decisión 2026-09-21: `coordinador_logistico` SÍ captura y edita costos del
 * embarque que opera (el paso 3 no le aparecía). La base de datos ya lo
 * permitía: `_assert_writer` exige el rol `operador` y
 * `roles_jerarquia('operador')` incluye a `coordinador_logistico`, así que no
 * hace falta migración.
 *
 * Decisión 2026-10-06: `gerente_operaciones` SÍ captura y edita costos/tarifas
 * del embarque. La base ya lo permitía vía `roles_jerarquia('operador')`.
 */
export const EDITAR_COSTOS_EMBARQUE: readonly AppRole[] = [
  "super_admin",
  "admin_org",
  "admin",
  "gerente_operaciones",
  "gerente_comercial",
  "operador",
  "coordinador_logistico",
  "ejecutivo_pricing",
  "vendedor",
];

/** Espejo exacto de `handleListClients` (`user-management/clientHandlers.ts`). */
export const VER_PORTAL_CLIENTE: readonly AppRole[] = [
  "super_admin", "admin_org", "admin", "operador", "coordinador_logistico", "ejecutivo_pricing", "gerente_operaciones",
];

/** Espejo exacto de `handleInviteClient` / `checkAdminAccess` (`user-management/clientHandlers.ts`). */
export const INVITAR_PORTAL_CLIENTE: readonly AppRole[] = ["super_admin", "admin_org", "admin"];

/** Espejo exacto de `public.revocar_usuario_portal_cliente` (`has_any_role_in_org_exact`). */
export const REVOCAR_PORTAL_CLIENTE: readonly AppRole[] = ["super_admin", "admin_org", "admin", "operador"];

/** Espejo exacto de RLS `"Tenant CRUD contactos_cliente"` (`has_role` expandido con `roles_jerarquia`). */
export const EDITAR_CONTACTOS_CLIENTE: readonly AppRole[] = [
  "super_admin", "admin_org", "admin", "gerente_operaciones", "coordinador_logistico", "operador", "contador", "auxiliar_contable",
];

