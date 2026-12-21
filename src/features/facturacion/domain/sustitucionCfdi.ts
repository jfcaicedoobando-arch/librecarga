import type { FacturaDetalle } from "../types/detalle";

type Referencia = Pick<FacturaDetalle, "sustituida_por" | "sustituida_por_ref">;
type Sustituta = Pick<FacturaDetalle, "id" | "estado" | "uuid_fiscal" | "facturapi_id" | "sustituye_a">;

// La sustituta puede vencer o pagarse mientras se completa el trámite de la original.
const ESTADOS_TIMBRADOS = new Set(["Emitida", "Vencida", "Parcialmente pagada", "Pagada"]);

/** Permite abrir el asistente sobre la misma factura, sin crear otro borrador. */
export function sustitutaReanudable({ sustituida_por, sustituida_por_ref: ref }: Referencia): string | null {
  if (!ref || ref.id !== sustituida_por) return null;
  return ref.estado === "Borrador" || ESTADOS_TIMBRADOS.has(ref.estado ?? "") ? ref.id : null;
}

/** El vínculo por sí solo no habilita cancelar. La Edge vuelve a validar los permisos y la relación 04. */
export function sustitutaListaParaCierre(
  originalId: string | null,
  nuevaId: string | null,
  factura: Sustituta | null | undefined,
): boolean {
  return !!originalId && !!factura && factura.id === nuevaId && factura.sustituye_a === originalId &&
    ESTADOS_TIMBRADOS.has(factura.estado ?? "") && !!factura.uuid_fiscal?.trim() &&
    !!factura.facturapi_id?.trim() && !factura.facturapi_id.startsWith("PENDING:");
}
