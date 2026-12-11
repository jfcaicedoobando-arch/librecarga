import { queryKeys } from "@/lib/query";
import { estadoCuenta } from "../queryKeys";

/** Read models affected by REP state, owned by the operation coordinator.
 * Identity stays unchanged; pending/error reconciliation uses the same effects.
 * Recording a payment has its own invalidation and must not depend on REP success.
 */
export function lecturasAfectadasPorRep(facturaId?: string) {
  return [
    ...(facturaId
      ? [queryKeys.facturas.pagos(facturaId), queryKeys.facturas.detail(facturaId)]
      : [queryKeys.facturas.pagosAll]),
    queryKeys.facturas.all,
    estadoCuenta.all,
    queryKeys.tesoreria.all,
    queryKeys.cxc.all,
    queryKeys.facturacion.repPendientes,
    queryKeys.facturacion.bandejaPrefix(),
    queryKeys.bandejas.all,
    queryKeys.dashboardEjecutivo.all,
    queryKeys.presupuesto.all,
    queryKeys.profit.all,
    queryKeys.direccion.all,
  ];
}
