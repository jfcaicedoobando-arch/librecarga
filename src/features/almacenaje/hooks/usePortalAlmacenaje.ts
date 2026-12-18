import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { scopeDePayload, usePayloadRequestId } from "@/lib/idempotency";
import { getErrorMessage } from "@/lib/errors";
import { notifyError, notifySuccess } from "@/lib/ui/appFeedback";
import { almacenajeKeys } from "../queryKeys";
import { fetchPortalAlmacenajes, solicitarSalidaAlmacenaje } from "../services/portal";

export function usePortalAlmacenajes(servicioId?: string) {
  return useQuery({
    queryKey: servicioId ? almacenajeKeys.portalDetalle(servicioId) : almacenajeKeys.portal(),
    queryFn: () => fetchPortalAlmacenajes(servicioId),
  });
}

export function useSolicitarSalidaAlmacenaje(servicioId: string) {
  const qc = useQueryClient();
  const intento = usePayloadRequestId();
  return useMutation({
    mutationFn: (v: { fecha: string; comentario: string }) => solicitarSalidaAlmacenaje({
      servicioId, ...v, requestId: intento.get(scopeDePayload([servicioId, v.fecha, v.comentario])),
    }),
    onSuccess: () => {
      intento.reset();
      void qc.invalidateQueries({ queryKey: almacenajeKeys.portalDetalle(servicioId) });
      void qc.invalidateQueries({ queryKey: almacenajeKeys.portal() });
      notifySuccess(undefined, { title: "Solicitud de salida enviada", description: "Operaciones revisará y confirmará la fecha." });
    },
    onError: (e: Error) => notifyError(undefined, { title: getErrorMessage(e) || "No se pudo solicitar la salida", error: e, method: "PORTAL_ALMACENAJE_SALIDA" }),
  });
}
