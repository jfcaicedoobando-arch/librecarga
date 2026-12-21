/**
 * v13.361.2 — Tipos y constantes compartidas del buzón de facturas de proveedor.
 * Extraído de `facturasEntrantes.ts` (Power of 10: archivos ≤ 200 líneas).
 */
import type { CfdiXmlMeta } from "@/lib/domain/cfdiXmlMeta";

export const BUCKET_CXP_INBOX = "cxp-inbox";

export interface FacturaEntranteRow {
  id: string;
  embarque_id: string;
  organization_id: string;
  archivo_path: string;
  archivo_hash: string;
  nombre_archivo: string;
  xml_path: string | null;
  xml_nombre: string | null;
  uuid_fiscal: string | null;
  rfc_emisor: string | null;
  folio_serie: string | null;
  fecha_emision: string | null;
  nota: string | null;
  estado: string;
  proveedor_id: string | null;
  proveedor_factura_id: string | null;
  folio_detectado: string | null;
  total_detectado: number | null;
  /** v13.744.0 — Subtotal del CFDI (sin IVA); es el importe que muestra el buzón. */
  subtotal_detectado: number | null;
  moneda_detectada: string | null;
  /** v13.503.0 — Monto capturado por operaciones al subir el documento. */
  monto_declarado: number | null;
  moneda_declarada: string | null;
  /** v13.506.0 — El operador declaró que no corresponde a un costo capturado. */
  sin_costo_capturado: boolean | null;
  rechazo_motivo: string | null;
  subido_por: string | null;
  capturado_por: string | null;
  created_at: string;
  /** v13.619.0 — `operador`: correo de quien generó el embarque. */
  embarques?: { expediente: string | null; operador?: string | null } | null;
  proveedores?: { nombre: string | null; origen_proveedor?: string | null } | null;
  /** v13.506.0 — Conceptos de costo sugeridos por el operador al subir. */
  embarque_facturas_entrantes_conceptos?: Array<{
    concepto_costo_id: string;
    monto_sugerido: number | null;
    conceptos_costo?: { concepto: string | null; moneda: string | null } | null;
  }> | null;
  /** v13.446.0 — Factura de proveedor en la que se capturó este documento. */
  proveedor_facturas?: {
    folio_interno: string | null;
    estado: string | null;
    total: number | null;
  } | null;
}

export const SELECT_COLS_ENTRANTES = `
  id, embarque_id, organization_id, archivo_path, archivo_hash, nombre_archivo, nota, estado,
  xml_path, xml_nombre, uuid_fiscal, rfc_emisor, folio_serie, fecha_emision,
  proveedor_id, proveedor_factura_id, folio_detectado, total_detectado, subtotal_detectado, moneda_detectada,
  monto_declarado, moneda_declarada, sin_costo_capturado,
  rechazo_motivo, subido_por, capturado_por, created_at,
  embarques:embarque_id(expediente, operador), proveedores:proveedor_id(nombre, origen_proveedor),
  proveedor_facturas:proveedor_factura_id(folio_interno, estado, total),
  embarque_facturas_entrantes_conceptos(concepto_costo_id, monto_sugerido,
  conceptos_costo:concepto_costo_id(concepto, moneda))
`;

export interface SubirFacturaEntranteInput {
  /** PDF de la factura (opcional si el proveedor sólo mandó el XML). */
  pdf: File | null;
  /** XML del CFDI (proveedores mexicanos). */
  xml: File | null;
  meta?: CfdiXmlMeta | null;
  embarqueId: string;
  organizationId: string;
  proveedorId?: string | null;
  nota?: string | null;
  /** v13.503.0 — Monto y moneda declarados por operaciones (cotejo de costos). */
  montoDeclarado?: number | null;
  monedaDeclarada?: string | null;
  /** v13.506.0 — Conceptos de costo que el operador dice que cubre el documento. */
  conceptosSugeridos?: ReadonlyArray<{ conceptoId: string; monto: number }>;
  sinCostoCapturado?: boolean;
}

/** Traduce errores de unicidad de Postgres a un mensaje entendible. */
export function mensajeDuplicadoEntrante(mensaje: string): string | null {
  if (/uq_efe_uuid_fiscal/i.test(mensaje)) {
    return "El XML de esta factura ya está en el buzón (mismo UUID fiscal).";
  }
  // N36 (Ola 4): índice único de xml_hash (organization_id, xml_hash).
  if (/uq_efe_org_xml_hash_vivo/i.test(mensaje)) {
    return "Este XML ya está en el buzón de esta organización.";
  }
  if (/duplicate key|unique/i.test(mensaje)) {
    return "Este archivo ya fue subido al buzón de este embarque.";
  }
  return null;
}
