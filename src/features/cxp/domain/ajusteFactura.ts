import Decimal from "decimal.js";
import type { FacturaCxP } from "../types";
import { esPagoAnticipo, type PagoConOrigenAnticipo } from "./pagoAnticipoOrigen";

interface AplicacionFactura extends PagoConOrigenAnticipo {
  id: string;
  es_ajuste: boolean;
  monto_en_moneda_factura: number | null;
  cuenta_bancaria_id: string | null;
  lote_id: string | null;
  bbva_movimientos: readonly { deleted_at?: string | null }[] | null;
}

export type AplicacionesFactura = readonly AplicacionFactura[];

/** El saldo cero también puede venir de un anticipo, una NC o aplicaciones mixtas. */
export function liquidadaPorAjuste(
  f: Pick<FacturaCxP, "estado" | "total" | "pagado" | "saldo" | "notas_credito">, pagos?: AplicacionesFactura,
): boolean {
  if (f.estado !== "Pagada" || f.saldo !== 0 || f.total <= 0 || f.notas_credito || !pagos?.length) return false;
  let aplicado = new Decimal(0);
  for (const p of pagos) {
    if (!p.es_ajuste || p.monto_en_moneda_factura == null || p.cuenta_bancaria_id ||
        p.lote_id || esPagoAnticipo(p) || p.bbva_movimientos?.some(m => !m.deleted_at)) return false;
    aplicado = aplicado.plus(p.monto_en_moneda_factura);
  }
  return aplicado.equals(f.total) && aplicado.equals(f.pagado);
}
