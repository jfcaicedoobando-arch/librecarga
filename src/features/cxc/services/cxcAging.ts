/**
 * Aging de Cuentas por Cobrar — wrapper de la RPC `cxc_aging_clientes`.
 *
 * v13.462.0: la RPC devuelve una fila por (cliente, moneda) para que MXN, USD
 * y EUR NO se sumen entre sí (mismo criterio que el aging de CxP).
 * Cubetas estándar compartidas: vigente, 1-30, 31-60, 61-90, +90 días.
 */
import { supabase } from "@/integrations/supabase/client";
import { todayLocalISO } from "@/lib/date/today";
import { sumarPorMoneda, sumarSaldos, type FilaAging, type TotalesAging } from "@/lib/aging/saldos";

export interface CxcAgingRow extends FilaAging {
  cliente_id: string;
  cliente_nombre: string;
}

export type CxcAgingTotals = TotalesAging;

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

export function calcularTotalesAging(rows: readonly CxcAgingRow[]): CxcAgingTotals {
  return sumarSaldos(rows ?? []);
}

export function calcularTotalesPorMoneda(rows: readonly CxcAgingRow[]): Record<string, CxcAgingTotals> {
  return sumarPorMoneda(rows ?? []);
}

export { monedasPresentes } from "@/lib/aging/buckets";
