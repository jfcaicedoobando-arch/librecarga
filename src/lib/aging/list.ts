import { cubetaDesdeFiltro } from "./reportScope";
import type { FilaAging } from "./saldos";

export interface FiltrosAging extends Record<string, string> {
  cubeta: string;
}

export const FILTROS_AGING: FiltrosAging = { cubeta: "todas" };

export function filtrarPorCubeta(row: FilaAging, filtros: FiltrosAging): boolean {
  const key = cubetaDesdeFiltro(filtros.cubeta);
  return key === "todas" || row[key] > 0;
}

export const ORDEN_SALDOS: Record<string, (a: FilaAging, b: FilaAging) => number> = {
  facturas: (a, b) => a.num_facturas - b.num_facturas,
  vigente: (a, b) => a.vigente - b.vigente,
  d_1_30: (a, b) => a.d_1_30 - b.d_1_30,
  d_31_60: (a, b) => a.d_31_60 - b.d_31_60,
  d_61_90: (a, b) => a.d_61_90 - b.d_61_90,
  mas_90: (a, b) => a.mas_90 - b.mas_90,
  saldo: (a, b) => a.saldo_total - b.saldo_total,
};
