import Decimal from "decimal.js";
import type { FacturaCxP } from "../types";
import type { PagoProveedorConMov } from "../services/pagosProveedorTypes";
import { esPagoAnticipo } from "./pagoAnticipoOrigen";

export type AplicacionesFactura = readonly Pick<PagoProveedorConMov,
  "id" | "es_ajuste" | "monto_en_moneda_factura" | "cuenta_bancaria_id" | "lote_id" |
  "es_anticipo_aplicado" | "anticipos_aplicaciones" | "bbva_movimientos">[];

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
