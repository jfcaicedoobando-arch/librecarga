import { useQueryClient } from "@tanstack/react-query";
import { invalidateSeguroFacturaDependencies } from "@/lib/query/invalidateSeguroFacturaDependencies";
import { useMutationWithFeedback } from "@/hooks/shared";
import { queryKeys } from "@/lib/query";
import { tesoreria as tesoreriaKeys } from "@/features/tesoreria/queryKeys";
import {
  ejecutarPagoProgramado,
  type EjecutarPagoProgramadoInput,
} from "@/features/tesoreria/services/ejecutarPagoProgramado";

import { esPagoProgramadoRevertido } from "@/features/tesoreria/domain/intentoPagoProgramado";

/** Ejecuta un pago programado: descuenta saldo de la cuenta y marca la factura. */
export function useEjecutarPagoProgramado() {
  const qc = useQueryClient();
  return useMutationWithFeedback({
    mutationFn: (input: EjecutarPagoProgramadoInput) => ejecutarPagoProgramado(input),
    invalidate: [tesoreriaKeys.all, queryKeys.cxp.all, queryKeys.proveedorFacturas.all],
    onSuccess: () => { void invalidateSeguroFacturaDependencies(qc); },
    onError: (error) => {
      if (!esPagoProgramadoRevertido(error)) return;
      for (const queryKey of [tesoreriaKeys.all, queryKeys.cxp.all, queryKeys.proveedorFacturas.all]) {
        void qc.invalidateQueries({ queryKey });
      }
      void invalidateSeguroFacturaDependencies(qc);
    },
    successTitle: "Pago registrado y aplicado a la factura",
    errorTitle: "No se pudo ejecutar el pago",
    errorMethod: "FEATURES_TESORERIA_HOOKS_USEEJECUTARPAGOPROGRAMADO",
  });
}
