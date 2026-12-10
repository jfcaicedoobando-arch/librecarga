/**
 * useEstadoCuentaEmail — envía el estado de cuenta del cliente por email.
 *
 * QW12 Tanda 3 — Quick Wins facturación.
 */
import { notifySuccess } from "@/lib/ui/appFeedback";
import { useMutationWithFeedback } from "@/hooks/shared/useMutationWithFeedback";
import {
  enviarEstadoCuentaEmail,
} from "@/features/cobranza/services/estadoCuentaService";

export function useEstadoCuentaEmail(options?: { onSuccess?: () => void }) {
  return useMutationWithFeedback({
    mutationFn: enviarEstadoCuentaEmail,
    errorTitle: "No se pudo enviar el estado de cuenta",
    errorMethod: "ENVIAR_ESTADO_CUENTA_EMAIL",
    onSuccess: (resultado) => {
      notifySuccess(undefined, {
        title: resultado.estado_envio === "ya_enviado" ? "Este envío ya estaba confirmado" : "Estado de cuenta enviado",
        description: resultado.enviado_a,
      });
      options?.onSuccess?.();
    },
  });
}
