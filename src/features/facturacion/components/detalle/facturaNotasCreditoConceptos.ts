/**
 * Parseo de conceptos del snapshot de emisión para sugerirlos en una Nota de
 * Crédito. Extraído de `FacturaNotasCreditoSeccion.tsx` para que ese archivo
 * exporte únicamente componentes (regla `react-refresh/only-export-components`).
 *
 * P1-IVA — la NC debe reversar el MISMO tratamiento fiscal de cada renglón de
 * la factura: se copian `tipo_iva` (los cinco tratamientos, incluido no objeto
 * SAT 01 y el 8% de frontera), la tasa realmente aplicada y las retenciones
 * ISR/IVA. Nada se infiere: un renglón sin tratamiento reconocido llega con
 * `tipo_iva: null` y el borrador bloquea la emisión con un aviso.
 */
import type { ConceptoNotaCredito, EstadoNotaCredito } from "@/features/facturacion/services/notasCredito";
import { esTratamientoNC } from "@/features/facturacion/utils/impuestosNotaCredito";

import { conceptosDeSnapshot } from "@/lib/financial/conceptosSnapshot";

export function cancelacionEnCurso(estado?: string | null) {
  return ["pending", "verifying"].includes((estado ?? "").toLowerCase());
}

export function admiteVinculos(n: { estado: EstadoNotaCredito; cancellation_status?: string | null }) {
  return (n.estado === "Timbrada" || n.estado === "Aplicada") && !cancelacionEnCurso(n.cancellation_status);
}

export function usaCuadreAgrupadoNC(snapshot: unknown): boolean {
  return snapshot != null && typeof snapshot === "object"
    && "evaluacion_fiscal" in snapshot && snapshot.evaluacion_fiscal != null;
}

export function parseConceptosSugeridos(snapshot: unknown): ConceptoNotaCredito[] {
  return conceptosDeSnapshot(snapshot).map((c) => ({
    descripcion: c.descripcion ?? c.concepto ?? "",
    cantidad: Number(c.cantidad ?? 1),
    precio_unitario: Number(c.precio_unitario ?? c.precio ?? c.importe ?? 0),
    clave_sat: c.clave_sat ?? "84111506",
    clave_unidad: c.clave_unidad ?? "E48",
    unidad: c.unidad ?? "Unidad de servicio",
    // La tasa del renglón original, no la tasa global de la organización.
    tasa_iva: c.tasa_iva_aplicada ?? c.tasa_iva ?? null,
    tipo_iva: esTratamientoNC(c.tipo_iva) ? c.tipo_iva : null,
    tasa_ret_isr: c.tasa_ret_isr ?? 0,
    tasa_ret_iva: c.tasa_ret_iva ?? 0,
    // AUDIT-144: linaje al renglón original; nunca se infiere si falta.
    concepto_factura_id: c.id || null,
  })).filter((c) => c.descripcion);
}
