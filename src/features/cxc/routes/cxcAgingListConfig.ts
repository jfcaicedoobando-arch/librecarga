import type { CxcAgingRow } from "@/features/cxc/services/cxcAging";

export interface CxcAgingFilters extends Record<string, string> {
  cubeta: string;
}

export const CXC_AGING_DEFAULT_FILTERS: CxcAgingFilters = { cubeta: "todas" };

/** Filtra filas de antigüedad CxC según la cubeta seleccionada. */
export function cxcAgingFilterPredicate(r: CxcAgingRow, ff: CxcAgingFilters): boolean {
  switch (ff.cubeta) {
    case "vigente": return r.vigente > 0;
    case "1_30": return r.d_1_30 > 0;
    case "31_60": return r.d_31_60 > 0;
    case "61_90": return r.d_61_90 > 0;
    case "mas_90": return r.mas_90 > 0;
    default: return true;
  }
}

/** Comparadores de ordenamiento para la tabla de antigüedad CxC. */
export const CXC_AGING_SORTERS: Record<string, (a: CxcAgingRow, b: CxcAgingRow) => number> = {
  cliente: (a, b) => a.cliente_nombre.localeCompare(b.cliente_nombre),
  facturas: (a, b) => a.num_facturas - b.num_facturas,
  vigente: (a, b) => a.vigente - b.vigente,
  d_1_30: (a, b) => a.d_1_30 - b.d_1_30,
  d_31_60: (a, b) => a.d_31_60 - b.d_31_60,
  d_61_90: (a, b) => a.d_61_90 - b.d_61_90,
  mas_90: (a, b) => a.mas_90 - b.mas_90,
  saldo: (a, b) => a.saldo_total - b.saldo_total,
};
