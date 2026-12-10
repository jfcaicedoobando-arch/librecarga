import { useMutation, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query";
import { notifyError, notifySuccess } from "@/lib/ui/appFeedback";
import { invalidateProfitDependencies } from "@/features/profit/hooks/invalidateProfitDependencies";
import { estadoCuenta } from "../queryKeys";
import { recuperarCobro } from "../application/registrarCobro";
import { cobroRevertido } from "../domain/intentoCobro";

export function useRecuperarCobro() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: recuperarCobro,
    retry: false,
    onSuccess: () => notifySuccess(undefined, { title: "Cobro confirmado",
      description: "Verifica el historial y, si corresponde, los complementos en REP pendientes." }),
    onError: (error) => notifyError(undefined, {
      title: cobroRevertido(error) ? "El cobro original fue revertido" : "No se pudo confirmar el cobro",
      description: "Revisa el historial de pagos antes de registrar otro depósito.", error,
    }),
    onSettled: () => {
      for (const queryKey of [estadoCuenta.all, queryKeys.facturas.all, queryKeys.facturacion.all,
        queryKeys.cxc.all, queryKeys.bandejas.all, queryKeys.tesoreria.all, queryKeys.comisiones.all]) {
        void qc.invalidateQueries({ queryKey });
      }
      invalidateProfitDependencies(qc);
    },
  });
}
