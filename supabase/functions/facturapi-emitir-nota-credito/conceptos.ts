import type { ConceptoNC } from "./helpers.ts";

function esConcepto(c: unknown): c is ConceptoNC {
  if (!c || typeof c !== "object" || Array.isArray(c)) return false;
  const v: Record<string, unknown> = { ...c };
  return typeof v.descripcion === "string" && !!v.descripcion.trim()
    && Number.isFinite(v.cantidad) && Number.isFinite(v.precio_unitario)
    && ["clave_sat", "clave_unidad", "unidad"].every(k => v[k] == null || typeof v[k] === "string")
    && ["tasa_iva", "tasa_ret_isr", "tasa_ret_iva"].every(k => v[k] == null || Number.isFinite(v[k]))
    && (v.tipo_iva == null || (typeof v.tipo_iva === "string"
      && ["gravado_16", "gravado_8", "tasa_0", "exento", "no_objeto"].includes(v.tipo_iva)));
}

/** La validación de la NC bloquea el documento entero si un renglón es ilegible. */
export function conceptosNotaCredito(datos: unknown): ConceptoNC[] {
  return Array.isArray(datos) && datos.every(esConcepto) ? datos : [];
}
