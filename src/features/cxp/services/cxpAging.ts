/**
 * Aging de Cuentas por Pagar — wrapper de la RPC `cxp_aging_proveedores`.
 * QW3 (v13.315.9): la RPC ahora devuelve una fila por (proveedor, moneda) para
 * que MXN, USD y EUR no se sumen entre sí en el reporte de antigüedad.
 */
import { supabase } from "@/integrations/supabase/client";
import { todayLocalISO } from "@/lib/date/today";
import { sumarPorMoneda, sumarSaldos, type FilaAging, type TotalesAging } from "@/lib/aging/saldos";
import type { Moneda } from "@/types/db";

export type MonedaAging = Moneda;

export interface CxpAgingRow extends FilaAging {
  proveedor_id: string;
  proveedor_nombre: string;
  moneda: MonedaAging;
}

export type CxpAgingTotals = TotalesAging;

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

export function calcularTotalesAging(rows: CxpAgingRow[]): CxpAgingTotals {
  return sumarSaldos(rows);
}

export function calcularTotalesPorMoneda(rows: CxpAgingRow[]): Record<string, CxpAgingTotals> {
  return sumarPorMoneda(rows);
}

export { monedasPresentes } from "@/lib/aging/buckets";
