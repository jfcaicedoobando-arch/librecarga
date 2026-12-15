import { notifyError } from "@/lib/ui/appFeedback";
import { getErrorMessage } from "@/lib/errors";
import { classifyError } from "@/lib/observability/classifyError";
import { RevisionEmbarqueRequerida } from "../domain/revisionEmbarqueRequerida";

export function notificarErrorAlGuardar(err: unknown, signal: AbortSignal, esperandoAcuse: boolean) {
  if (signal.aborted) return;
  if (esperandoAcuse && (err instanceof RevisionEmbarqueRequerida || classifyError(err).kind === "network")) {
    notifyError(undefined, {
      title: "Guardado sin confirmar",
      description: err instanceof RevisionEmbarqueRequerida ? err.message
        : "Se perdió la conexión. Revisa el detalle del embarque. Si falta el cambio, pulsa Guardar sin modificar la captura para recuperar el mismo intento.",
      method: "GUARDADO_EMBARQUE_SIN_CONFIRMAR",
    });
    return;
  }
  const msg = getErrorMessage(err);
  const conflicto = typeof err === "object" && err !== null && "message" in err
    && String(err.message).includes("LC_CONFLICTO_CONCURRENCIA");
  notifyError(undefined, {
    title: conflicto ? "Otro usuario modificó este embarque" : "Error al actualizar",
    description: conflicto ? "Recarga la página para ver los cambios más recientes y vuelve a guardar." : msg,
    error: err,
    method: "HANDLE_SAVE",
  });
}
