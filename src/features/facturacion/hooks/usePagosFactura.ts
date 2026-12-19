import { useMemo } from "react";
import { abrirIntentoCobro } from "../domain/intentoCobro";
import { cobrarFactura } from "../application/registrarCobro";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query";
import { estadoCuenta } from "../queryKeys";
import { invalidateProfitDependencies } from "@/features/profit/hooks/invalidateProfitDependencies";
import {
  listarPagosFactura,
  eliminarPagoFactura,
  type RegistrarPagoInput,
} from "@/features/facturacion/services/pagos";
import { notifyError, notifySuccess, notifyWarning } from "@/lib/ui/appFeedback";
import { getErrorMessage } from "@/lib/errors";

interface PagosFacturaOptions {
  refetchWhileRepPending?: boolean;
}

export function usePagosFactura(facturaId: string | undefined, options: PagosFacturaOptions = {}) {
  return useQuery({
    queryKey: queryKeys.facturas.pagos(facturaId ?? ""),
    queryFn: () => listarPagosFactura(facturaId!),
    enabled: !!facturaId,
    refetchInterval: options.refetchWhileRepPending
      ? (query) => {
          const pagos = query.state.data ?? [];
          const pendiente = pagos.some((p) =>
            ["pending", "verifying"].includes(p.rep_cancellation_status ?? ""),
          );
          return pendiente ? 15_000 : false;
        }
      : false,
  });
}

function invalidarFacturasYPagos(qc: ReturnType<typeof useQueryClient>, facturaId: string) {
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

// NOTA: el dialog `DialogRegistrarPago` ya muestra su propio toast de éxito.
// El toast de error vive aquí (convención del proyecto) para no duplicarlo en callers.
export function useRegistrarPagoFactura(facturaId?: string) {
  const apertura = useMemo(() => abrirIntentoCobro("individual", facturaId), [facturaId]);
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: RegistrarPagoInput) => cobrarFactura(apertura, input),
    onSuccess: (_d, vars) => invalidarFacturasYPagos(qc, vars.factura_id),
    onError: (error: Error, vars) => {
      notifyError(undefined, {
        title: "No se pudo registrar pago",
        description: getErrorMessage(error),
        error,
        method: "REGISTER_PAYMENT",
        context: { facturaId: vars.factura_id, cuentaBancariaId: vars.cuenta_bancaria_id },
      });
    },
  });
}

export function useEliminarPagoFactura() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (params: { id: string; facturaId: string }) => eliminarPagoFactura(params.id),
    onSuccess: (res, vars) => {
      invalidarFacturasYPagos(qc, vars.facturaId);
      if (res?.lotePendienteRevision) {
        notifyWarning(undefined, { title: "Pago eliminado. Revisa el lote en Conciliación",
          description: "El depósito conserva su importe porque aún hay cobros vigentes en el lote." });
        return;
      }
      notifySuccess(undefined, { title: "Pago eliminado" });
    },
    onError: (error: Error) => {
      notifyError(undefined, { title: "No se pudo eliminar pago", description: getErrorMessage(error), error, method: "DELETE_PAYMENT" });
    },
  });
}
