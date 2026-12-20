/**
 * Aging de Cuentas por Cobrar — wrapper de la RPC `cxc_aging_clientes`.
 *
 * v13.462.0: la RPC devuelve una fila por (cliente, moneda) para que MXN, USD
 * y EUR NO se sumen entre sí (mismo criterio que el aging de CxP).
 * Cubetas estándar compartidas: vigente, 1-30, 31-60, 61-90, +90 días.
 */
import Decimal from "decimal.js";
import { supabase } from "@/integrations/supabase/client";
import { todayLocalISO } from "@/lib/date/today";
import { monedasPresentes } from "@/lib/aging/buckets";
import { roundMoney } from "@/lib/financial/financialUtils";

export interface CxcAgingRow {
  cliente_id: string;
  cliente_nombre: string;
  moneda: string;
  saldo_total: number;
  vigente: number;
  d_1_30: number;
  d_31_60: number;
  d_61_90: number;
  mas_90: number;
  num_facturas: number;
}

export interface CxcAgingTotals {
  vigente: number;
  d_1_30: number;
  d_31_60: number;
  d_61_90: number;
  mas_90: number;
  total: number;
}

export async function fetchCxcAging(
  fecha?: string,
  organizationId?: string | null,
): Promise<CxcAgingRow[]> {
  const { data, error } = await supabase.rpc("cxc_aging_clientes", {
    p_fecha: fecha ?? todayLocalISO(),
    p_org: organizationId ?? undefined,
  });
  if (error) throw error;
  return (data ?? []).map((r) => ({
    cliente_id: r.cliente_id,
    cliente_nombre: r.cliente_nombre,
    moneda: (r.moneda ?? "MXN").toUpperCase(),
    saldo_total: Number(r.saldo_total),
    vigente: Number(r.vigente),
    d_1_30: Number(r.d_1_30),
    d_31_60: Number(r.d_31_60),
    d_61_90: Number(r.d_61_90),
    mas_90: Number(r.mas_90),
    num_facturas: Number(r.num_facturas),
  }));
}

/**
 * Suma cubetas SIN mezclar monedas: quien la usa debe filtrar por moneda antes.
 * Si se le pasan monedas distintas el resultado no es interpretable.
 */
export function calcularTotalesAging(rows: readonly CxcAgingRow[]): CxcAgingTotals {
  let vigente = new Decimal(0);
  let d_1_30 = new Decimal(0);
  let d_31_60 = new Decimal(0);
  let d_61_90 = new Decimal(0);
  let mas_90 = new Decimal(0);
  let total = new Decimal(0);
  for (const r of rows ?? []) {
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

/** Totales agrupados por moneda (`MXN`, `USD`, `EUR`, …). */
export function calcularTotalesPorMoneda(
  rows: readonly CxcAgingRow[],
): Record<string, CxcAgingTotals> {
  const porMoneda = new Map<string, CxcAgingRow[]>();
  for (const r of rows ?? []) {
    const lista = porMoneda.get(r.moneda) ?? [];
    lista.push(r);
    porMoneda.set(r.moneda, lista);
  }
  const map: Record<string, CxcAgingTotals> = {};
  for (const [moneda, grupo] of porMoneda) {
    map[moneda] = calcularTotalesAging(grupo);
  }
  return map;
}

export { monedasPresentes };
