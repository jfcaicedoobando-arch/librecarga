import { useQueryClient } from "@tanstack/react-query";
import { invalidateSeguroFacturaDependencies } from "@/lib/query/invalidateSeguroFacturaDependencies";
import { invalidateProfitDependencies } from "@/features/profit/hooks/invalidateProfitDependencies";
import { useMutationWithFeedback } from "@/hooks/shared";
import { queryKeys } from "@/lib/query";
import { tesoreria as tesoreriaKeys } from "@/features/tesoreria/queryKeys";
import {
  ejecutarPagoProgramado,
  type EjecutarPagoProgramadoInput,
} from "@/features/tesoreria/services/ejecutarPagoProgramado";

import { esPagoProgramadoRevertido } from "@/features/tesoreria/domain/intentoPagoProgramado";

const INVALIDATE_KEYS = [
  tesoreriaKeys.all,
  queryKeys.cxp.all,
  queryKeys.proveedorFacturas.all,
  queryKeys.bandejas.all,
  queryKeys.proveedores.all,
];

/** Ejecuta un pago programado: descuenta saldo de la cuenta y marca la factura. */
export function useEjecutarPagoProgramado() {
  const qc = useQueryClient();
  return useMutationWithFeedback({
    mutationFn: (input: EjecutarPagoProgramadoInput) => ejecutarPagoProgramado(input),
    invalidate: INVALIDATE_KEYS,
    onSuccess: () => {
      void invalidateSeguroFacturaDependencies(qc);
      invalidateProfitDependencies(qc);
    },
    onError: (error) => {
      if (!esPagoProgramadoRevertido(error)) return;
      for (const queryKey of INVALIDATE_KEYS) {
        void qc.invalidateQueries({ queryKey });
      }
      void invalidateSeguroFacturaDependencies(qc);
      invalidateProfitDependencies(qc);
    },
    successTitle: "Pago registrado y aplicado a la factura",
    errorTitle: "No se pudo ejecutar el pago",
    errorMethod: "FEATURES_TESORERIA_HOOKS_USEEJECUTARPAGOPROGRAMADO",
  });
}
