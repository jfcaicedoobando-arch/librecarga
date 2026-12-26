/**
 * KPIs del encabezado de una factura de proveedor (recibida).
 * v13.350.0: delega en el constructor compartido `buildKpisDocumento`.
 */
import type { DocumentoKpi } from "@/lib/domain/documentoKpis";
import { buildKpisDocumento } from "@/lib/domain/documentoKpis";
import type { FacturaCxP } from "@/features/cxp/types";

export function buildKpisFacturaProveedor(f: FacturaCxP): DocumentoKpi[] {
  const kpis = buildKpisDocumento({
    total: f.total,
    pagado: f.pagado,
    saldo: f.saldo,
    moneda: f.moneda,
    cancelada: f.estado === "Cancelada",
    fechaVencimiento: f.fecha_vencimiento,
    diasCredito: f.dias_credito,
    diasVencido: f.dias_vencido,
    etiquetaPagado: "Pagado",
  });
  // Conservar saldo y desglose si hubo ajustes, abonos parciales o importes distintos.
  if (f.estado !== "Pagada" || Number(f.saldo) !== 0) return kpis;
  return kpis.filter(kpi => kpi.label !== "Vence el" && (kpi.label !== "Pagado" || Number(f.total) !== Number(f.pagado)));
}
