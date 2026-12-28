import type { QueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query";
import { estadoCuenta } from "../queryKeys";
import { invalidateProfitDependencies } from "@/features/profit/hooks/invalidateProfitDependencies";

export function invalidarFacturasYPagos(qc: QueryClient, facturaId: string) {
  qc.invalidateQueries({ queryKey: queryKeys.facturas.all });
  qc.invalidateQueries({ queryKey: estadoCuenta.all });
  qc.invalidateQueries({ queryKey: queryKeys.tesoreria.all });
  qc.invalidateQueries({ queryKey: queryKeys.facturas.pagos(facturaId) });
  // Registrar/eliminar un pago impacta cartera vencida e ingresos cobrados
  // (Dashboard Ejecutivo, EERR, Presupuesto vs Real). v13.300.33.
  // A8: el aging CxC y la cartera pendiente cambian con cada abono — antes
  // quedaban obsoletos hasta que vencía el staleTime.
  qc.invalidateQueries({ queryKey: queryKeys.cxc.all });
  qc.invalidateQueries({ queryKey: queryKeys.bandejas.carteraPendiente });
  qc.invalidateQueries({ queryKey: queryKeys.facturacion.bandejaPrefix() });
  qc.invalidateQueries({ queryKey: queryKeys.comisiones.all });
  invalidateProfitDependencies(qc);
}
