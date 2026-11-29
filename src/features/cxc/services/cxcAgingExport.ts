/**
 * Exportación CSV de la antigüedad de saldos de CxC (por cliente).
 */
import { toCsv } from "@/lib/csv/serializeCsv";
import { downloadCsvWithFeedback } from "@/lib/ui/notifyCsvExport";
import type { CxcAgingRow } from "@/features/cxc/services/cxcAging";
import { CUBETAS_AGING, CUBETA_LABELS } from "@/lib/aging/buckets";
import { CXC_AGING_ALCANCE, CXC_AGING_FECHA_LABEL } from "../domain/agingScope";
import { AGING_EXPORT_ALCANCE, describirFiltrosAging, type AgingTableFilters } from "@/lib/aging/reportScope";

export function exportarCxcAgingCsv(
  rows: readonly CxcAgingRow[],
  moneda: string,
  fecha: string,
  filtros: AgingTableFilters = {},
) {
  // Encabezados de cubeta derivados del catálogo único (paso 6 de la auditoría).
  const headers = ["Cliente", "Moneda", "Facturas", ...CUBETAS_AGING.map((c) => CUBETA_LABELS[c]), "Total", CXC_AGING_FECHA_LABEL, "Alcance del saldo", "Filtros de tabla", "Alcance de filas"];
  const dataRows = (rows ?? []).map((r) => [
    r.cliente_nombre ?? "",
    r.moneda ?? "",
    String(r.num_facturas),
    String(r.vigente),
    String(r.d_1_30),
    String(r.d_31_60),
    String(r.d_61_90),
    String(r.mas_90),
    String(r.saldo_total),
    fecha,
    CXC_AGING_ALCANCE,
    describirFiltrosAging(filtros),
    AGING_EXPORT_ALCANCE,
  ]);
  downloadCsvWithFeedback({
    filename: `aging-cxc-${moneda}-${fecha}.csv`,
    csv: toCsv(headers, dataRows, ",", [2, 3, 4, 5, 6, 7, 8]),
    rowCount: rows?.length ?? 0,
    emptyWarning: { description: "No hay saldos de clientes para exportar con los filtros actuales." },
  });
}
