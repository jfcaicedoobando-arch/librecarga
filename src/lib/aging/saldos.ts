import Decimal from "decimal.js";
import { roundMoney } from "@/lib/financial/financialUtils";
import type { CubetaAging } from "./buckets";

export interface FilaAging extends Record<CubetaAging, number> {
  moneda: string;
  saldo_total: number;
  num_facturas: number;
}

export interface TotalesAging extends Record<CubetaAging, number> {
  total: number;
}

/** Una sola moneda. El saldo de la RPC se suma aparte y sólo se redondea al final. */
export function sumarSaldos(rows: readonly FilaAging[]): TotalesAging {
  let vigente = new Decimal(0);
  let d_1_30 = new Decimal(0);
  let d_31_60 = new Decimal(0);
  let d_61_90 = new Decimal(0);
  let mas_90 = new Decimal(0);
  let total = new Decimal(0);
  for (const r of rows) {
    vigente = vigente.plus(r.vigente);
    d_1_30 = d_1_30.plus(r.d_1_30);
    d_31_60 = d_31_60.plus(r.d_31_60);
    d_61_90 = d_61_90.plus(r.d_61_90);
    mas_90 = mas_90.plus(r.mas_90);
    total = total.plus(r.saldo_total);
  }
  return {
    vigente: roundMoney(vigente.toNumber()),
    d_1_30: roundMoney(d_1_30.toNumber()),
    d_31_60: roundMoney(d_31_60.toNumber()),
    d_61_90: roundMoney(d_61_90.toNumber()),
    mas_90: roundMoney(mas_90.toNumber()),
    total: roundMoney(total.toNumber()),
  };
}

export function sumarPorMoneda(rows: readonly FilaAging[]): Record<string, TotalesAging> {
  const porMoneda = new Map<string, FilaAging[]>();
  for (const r of rows) {
    const lista = porMoneda.get(r.moneda) ?? [];
    lista.push(r);
    porMoneda.set(r.moneda, lista);
  }
  const map: Record<string, TotalesAging> = {};
  for (const [moneda, grupo] of porMoneda) {
    map[moneda] = sumarSaldos(grupo);
  }
  return map;
}
