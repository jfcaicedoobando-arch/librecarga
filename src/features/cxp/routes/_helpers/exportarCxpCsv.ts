/**
 * Exporta el listado de CxP visible a un CSV descargable.
 * Extraído de `Cxp.tsx` (v13.317.9) para respetar el límite Power of 10.
 *
 * v13.320.25 — Tanda 1 auditoría toasts: usa `downloadCsvWithFeedback` para
 * confirmar éxito o avisar cuando no hay filas para exportar.
 */
import type { FacturaCxP } from "@/features/cxp/services";
import { toCsv } from "@/lib/csv/serializeCsv";
import { todayLocalISO } from "@/lib/date/today";
import { downloadCsvWithFeedback } from "@/lib/ui/notifyCsvExport";

const formatAmount = (n: number): string => (Number.isFinite(n) ? n.toFixed(2) : "0.00");

export function exportarCxpCsv(rows: readonly FacturaCxP[]) {
  const headers = [
    "Folio", "Folio Prov", "Proveedor", "Emisión", "Vencimiento",
    "Moneda", "Total", "Pagado", "Saldo", "Estado",
  ];
  const dataRows = (rows ?? []).map((r) => [
    r.folio_interno ?? "",
    r.folio_proveedor ?? "",
    r.proveedor_nombre ?? "",
    r.fecha_emision ?? "",
    r.fecha_vencimiento ?? "",
    r.moneda ?? "",
    formatAmount(r.total),
    formatAmount(r.pagado),
    formatAmount(r.saldo),
    r.estatus ?? "",
  ]);
  downloadCsvWithFeedback({
    filename: `cxp-facturas-${todayLocalISO()}.csv`,
    csv: toCsv(headers, dataRows, ",", [6, 7, 8]),
    rowCount: rows?.length ?? 0,
    emptyWarning: { description: "No hay facturas CxP para exportar con los filtros actuales." },
  });
}
