import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query";
import { getErrorMessage } from "@/lib/errors";
import { notifyError, notifySuccess } from "@/lib/ui/appFeedback";
import { scopeDePayload, usePayloadRequestId } from "@/lib/idempotency";
import { almacenajeKeys } from "../queryKeys";
import {
  confirmarIngreso, confirmarCargos, resolverSalida, fetchOperacionAlmacenaje,
} from "../services/operacion";

export function useAlmacenajeOperacion(embarqueId: string) {
  return useQuery({
    queryKey: almacenajeKeys.porEmbarque(embarqueId),
    queryFn: () => fetchOperacionAlmacenaje(embarqueId),
  });
}

function useInvalidarAlmacenaje(embarqueId: string) {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: almacenajeKeys.porEmbarque(embarqueId) });
    void qc.invalidateQueries({ queryKey: almacenajeKeys.portal() });
    void qc.invalidateQueries({ queryKey: queryKeys.embarques.eventos(embarqueId) });
    void qc.invalidateQueries({ queryKey: queryKeys.embarques.single(embarqueId) });
    void qc.invalidateQueries({ queryKey: queryKeys.embarques.conceptosCosto(embarqueId) });
    void qc.invalidateQueries({ queryKey: queryKeys.embarques.conceptosVenta(embarqueId) });
    void qc.invalidateQueries({ queryKey: queryKeys.embarques.full(embarqueId) });
    void qc.invalidateQueries({ queryKey: queryKeys.embarques.reconciliacion(embarqueId) });
    void qc.invalidateQueries({ queryKey: queryKeys.embarques.reconciliacion3cRoot(embarqueId) });
    void qc.invalidateQueries({ queryKey: queryKeys.embarques.alertasResumenRoot });
  };
}

function errorOperacion(error: Error, titulo: string) {
  notifyError(undefined, { title: getErrorMessage(error) || titulo, error, method: "ALMACENAJE_OPERACION" });
}

export function useAlmacenajeMutaciones(embarqueId: string) {
  const invalidar = useInvalidarAlmacenaje(embarqueId);
  const intentoIngreso = usePayloadRequestId();
  const intentoCargos = usePayloadRequestId();
  const ingreso = useMutation({
    mutationFn: ({ servicioId, fecha }: { servicioId: string; fecha: string }) =>
      confirmarIngreso(servicioId, fecha, intentoIngreso.get(scopeDePayload([embarqueId, servicioId, fecha]))),
    onSuccess: () => { intentoIngreso.reset(); invalidar(); notifySuccess(undefined, { title: "Ingreso al almacén confirmado" }); },
    onError: (e: Error) => errorOperacion(e, "No se pudo confirmar el ingreso"),
  });
  const cargos = useMutation({
    mutationFn: (servicioId: string) =>
      confirmarCargos(servicioId, intentoCargos.get(scopeDePayload([embarqueId, servicioId, "cargos"]))),
    onSuccess: () => { intentoCargos.reset(); invalidar(); notifySuccess(undefined, { title: "Cargos de almacenaje confirmados" }); },
    onError: (e: Error) => errorOperacion(e, "No se pudieron confirmar los cargos"),
  });
  const salida = useMutation({
    mutationFn: resolverSalida,
    onSuccess: (_, v) => { invalidar(); notifySuccess(undefined, { title: v.decision === "confirmada" ? "Salida confirmada" : "Solicitud de salida rechazada" }); },
    onError: (e: Error) => errorOperacion(e, "No se pudo resolver la salida"),
  });
  return { ingreso, cargos, salida };
}
