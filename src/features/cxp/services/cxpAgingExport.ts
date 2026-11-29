/**
 * Exportación CSV de la antigüedad de saldos de CxP (por proveedor).
 */
import { toCsv } from "@/lib/csv/serializeCsv";
import { downloadCsvWithFeedback } from "@/lib/ui/notifyCsvExport";
import { CXP_AGING_ALCANCE, type CxpAgingRow } from "@/features/cxp/services/cxpAging";
import { CUBETAS_AGING, CUBETA_LABELS } from "@/lib/aging/buckets";
import { AGING_EXPORT_ALCANCE, describirFiltrosAging, type AgingTableFilters } from "@/lib/aging/reportScope";

export function exportarCxpAgingCsv(
  rows: readonly CxpAgingRow[],
  moneda: string,
  fecha: string,
  filtros: AgingTableFilters = {},
) {
  // Encabezados de cubeta derivados del catálogo único (paso 6 de la auditoría).
  const headers = ["Proveedor", "Moneda", "Facturas", ...CUBETAS_AGING.map((c) => CUBETA_LABELS[c]), "Total", "Fecha para antigüedad", "Filtros de tabla", "Alcance de filas", "Alcance de saldos"];
  const dataRows = (rows ?? []).map((r) => [
    r.proveedor_nombre ?? "",
    r.moneda ?? "",
    String(r.num_facturas),
    String(r.vigente),
    String(r.d_1_30),
    String(r.d_31_60),
    String(r.d_61_90),
    String(r.mas_90),
    String(r.saldo_total),
    fecha,
    describirFiltrosAging(filtros),
    AGING_EXPORT_ALCANCE,
    CXP_AGING_ALCANCE,
  ]);
  downloadCsvWithFeedback({
    filename: `aging-cxp-${moneda}-${fecha}.csv`,
    csv: toCsv(headers, dataRows, ",", [2, 3, 4, 5, 6, 7, 8]),
    rowCount: rows?.length ?? 0,
    emptyWarning: { description: "No hay saldos de proveedores para exportar con los filtros actuales." },
  });
}
