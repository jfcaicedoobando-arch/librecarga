import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { queryKeys } from "@/lib/query";
import { getErrorMessage } from "@/lib/errors";
import { notifyError, notifySuccess } from "@/lib/ui/appFeedback";
import { scopeDePayload, usePayloadRequestId } from "@/lib/idempotency";
import { almacenajeKeys } from "../queryKeys";
import { fetchOperacionAlmacenaje } from "../services/operacion";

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
    mutationFn: async ({ servicioId, fecha }: { servicioId: string; fecha: string }) => {
      const { error } = await supabase.rpc("almacenaje_confirmar_ingreso", {
        p_servicio_id: servicioId, p_fecha: fecha,
        p_request_id: intentoIngreso.get(scopeDePayload([embarqueId, servicioId, fecha])),
      });
      if (error) throw error;
    },
    onSuccess: () => { intentoIngreso.reset(); invalidar(); notifySuccess(undefined, { title: "Ingreso al almacén confirmado" }); },
    onError: (e: Error) => errorOperacion(e, "No se pudo confirmar el ingreso"),
  });
  const cargos = useMutation({
    mutationFn: async (servicioId: string) => {
      const { error } = await supabase.rpc("almacenaje_confirmar_cargos", {
        p_servicio_id: servicioId, p_request_id: intentoCargos.get(scopeDePayload([embarqueId, servicioId, "cargos"])),
      });
      if (error) throw error;
    },
    onSuccess: () => { intentoCargos.reset(); invalidar(); notifySuccess(undefined, { title: "Cargos de almacenaje confirmados" }); },
    onError: (e: Error) => errorOperacion(e, "No se pudieron confirmar los cargos"),
  });
  const salida = useMutation({
    mutationFn: async (v: { salidaId: string; decision: "confirmada" | "rechazada"; fechaReal: string | null; motivo: string }) => {
      const { error } = await supabase.rpc("almacenaje_resolver_salida", {
        p_salida_id: v.salidaId, p_decision: v.decision, p_fecha_real: v.fechaReal ?? "", p_motivo: v.motivo,
      });
      if (error) throw error;
    },
    onSuccess: (_, v) => { invalidar(); notifySuccess(undefined, { title: v.decision === "confirmada" ? "Salida confirmada" : "Solicitud de salida rechazada" }); },
    onError: (e: Error) => errorOperacion(e, "No se pudo resolver la salida"),
  });
  return { ingreso, cargos, salida };
}
