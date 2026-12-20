/**
 * Aging de Cuentas por Pagar — wrapper de la RPC `cxp_aging_proveedores`.
 * QW3 (v13.315.9): la RPC ahora devuelve una fila por (proveedor, moneda) para
 * que MXN, USD y EUR no se sumen entre sí en el reporte de antigüedad.
 */
import Decimal from "decimal.js";
import { supabase } from "@/integrations/supabase/client";
import { todayLocalISO } from "@/lib/date/today";
import { roundMoney } from "@/lib/financial/financialUtils";
import type { Moneda } from "@/types/db";

/**
 * Ola 19 · paso 5: antes era `... | string`, lo que anulaba la validación de
 * tipos (cualquier cadena pasaba). Ahora es el alias central del enum de la base.
 */
export type MonedaAging = Moneda;

export interface CxpAgingRow {
  proveedor_id: string;
  proveedor_nombre: string;
  moneda: MonedaAging;
  saldo_total: number;
  vigente: number;
  d_1_30: number;
  d_31_60: number;
  d_61_90: number;
  mas_90: number;
  num_facturas: number;
}

export interface CxpAgingTotals {
  vigente: number;
  d_1_30: number;
  d_31_60: number;
  d_61_90: number;
  mas_90: number;
  total: number;
}

/** Alcance temporal de la cartera tanto en pantalla como en CSV. */
export const CXP_AGING_ALCANCE = "Cartera actual reclasificada por antigüedad; no es un cierre histórico. Incluye facturas posteriores a la fecha seleccionada y los pagos y notas de crédito aplicados actualmente.";

/** `fecha` sólo determina las cubetas; la RPC conserva los saldos actuales. */
export async function fetchCxpAging(
  fecha?: string,
  organizationId?: string | null,
): Promise<CxpAgingRow[]> {
  const { data, error } = await supabase.rpc("cxp_aging_proveedores", {
    p_fecha: fecha ?? todayLocalISO(),
    p_org: organizationId ?? undefined,
  });
  if (error) throw error;
  return (data ?? []).map((r) => ({
    proveedor_id: r.proveedor_id,
    proveedor_nombre: r.proveedor_nombre,
    moneda: (r.moneda ?? "MXN") as MonedaAging,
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
 * Suma cubetas de un conjunto de filas SIN mezclar monedas.
 * Nota: quien la use debe filtrar por moneda antes; si se le pasan monedas
 * distintas devuelve una suma numérica que no es interpretable económicamente.
 */
export function calcularTotalesAging(rows: CxpAgingRow[]): CxpAgingTotals {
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

/**
 * QW3 — Totales agrupados por moneda. La clave es la moneda (`MXN`, `USD`, `EUR`, …)
 * y el valor son las cubetas sumadas para esa moneda.
 */
export function calcularTotalesPorMoneda(rows: CxpAgingRow[]): Record<string, CxpAgingTotals> {
  const porMoneda = new Map<string, CxpAgingRow[]>();
  for (const r of rows) {
    const lista = porMoneda.get(r.moneda) ?? [];
    lista.push(r);
    porMoneda.set(r.moneda, lista);
  }
  const map: Record<string, CxpAgingTotals> = {};
  for (const [moneda, grupo] of porMoneda) {
    map[moneda] = calcularTotalesAging(grupo);
  }
  return map;
}

/**
 * Monedas presentes en las filas (MXN/USD/EUR primero).
 * v13.462.0 — delega en el helper compartido `@/lib/aging/buckets`.
 */
export { monedasPresentes } from "@/lib/aging/buckets";
