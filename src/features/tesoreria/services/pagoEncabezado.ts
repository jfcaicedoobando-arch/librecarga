import { num } from "@/lib/mappers/_helpers";
import type { TipoPago } from "@/features/tesoreria/domain/libroPagos.tipos";

export function str(v: unknown): string | null {
  return typeof v === "string" && v !== "" ? v : null;
}

export function tipoPago(v: unknown): TipoPago {
  return v === "cobro" || v === "anticipo" || v === "devolucion_anticipo" ? v : "pago";
}

export function datosPago(row: Record<string, unknown>) {
  return {
    moneda: String(row.moneda ?? "MXN"),
    monto: num(row.monto),
    // Un tipo de cambio ausente, inválido o cero sigue siendo desconocido.
    tipo_cambio: num(row.tipo_cambio) || null,
    monto_mxn: row.monto_mxn == null ? null : num(row.monto_mxn),
    metodo_pago: str(row.metodo_pago),
    referencia: str(row.referencia),
    cuenta_bancaria_id: str(row.cuenta_bancaria_id),
    cuenta_alias: str(row.cuenta_alias),
    cuenta_banco: str(row.cuenta_banco),
    notas: str(row.notas),
    embarque_id: str(row.embarque_id),
    diferencia_cambiaria_mxn: num(row.diferencia_cambiaria_mxn),
    estado_rep: str(row.estado_rep),
    folio_rep: str(row.folio_rep),
    es_ajuste: row.es_ajuste === true,
  };
}
