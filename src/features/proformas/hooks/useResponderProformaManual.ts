import { useMutation, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query";
import { notifyError, notifySuccess, notifyWarning } from "@/lib/ui/appFeedback";
import {
  actualizarEstadoClienteProforma,
  type RespuestaCliente,
} from "@/features/proformas/services/respuestaCliente";

export interface ResponderProformaManualInput {
  proformaId: string;
  numero: string;
  modo: Exclude<RespuestaCliente, "pendiente">;
  motivo: string;
}

const PERMISSION_DENIED_RE = /no tienes permisos|permission denied|not authorized|forbidden|acceso denegado/i;

export function useResponderProformaManual() {
  const qc = useQueryClient();

  return useMutation({
    mutationFn: ({ proformaId, modo, motivo }: ResponderProformaManualInput) =>
      actualizarEstadoClienteProforma(proformaId, modo, motivo),
    onSuccess: async (_data, { numero, modo }) => {
      notifySuccess(undefined, {
        title: modo === "aceptada"
          ? `Proforma ${numero} marcada como aceptada`
          : `Proforma ${numero} marcada como rechazada`,
      });
      await Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.proformas.all }),
        qc.invalidateQueries({ queryKey: queryKeys.facturacion.bandejaPrefix() }),
        qc.invalidateQueries({ queryKey: queryKeys.embarques.fullRoot }),
        qc.invalidateQueries({ queryKey: queryKeys.embarques.conceptosVenta() }),
      ]);
    },
    onError: (e: unknown) => {
      const msg = e instanceof Error ? e.message : "";
      if (PERMISSION_DENIED_RE.test(msg)) {
        notifyWarning(undefined, {
          title: "Acción no permitida",
          description: msg,
        });
        return;
      }
      notifyError(undefined, {
        title: "Error al actualizar",
        description: msg,
        error: e,
        method: "PROFORMAS_RESPUESTA_MANUAL",
      });
    },
  });
}
