import { useOrganization } from "@/lib/contexts/OrganizationContext";
/**
 * OLA B · B.1 — Lectura y reintento de la cola de recálculo de comisiones.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query";
import { notifyError, notifySuccess, notifyWarning } from "@/lib/ui/appFeedback";
import { getErrorMessage } from "@/lib/errors";
import {
  fetchComisionesPendientes,
  reprocesarComisionesPendientes,
} from "@/features/comisiones/services/recalculoPendiente";

export function useComisionesPendientes() {
  const { organizationId } = useOrganization();
  return useQuery({
    queryKey: queryKeys.comisiones.recalculoPendiente(organizationId),
    enabled: !!organizationId,
    queryFn: () => fetchComisionesPendientes(organizationId),
    staleTime: 60_000,
  });
}

export function useReprocesarComisionesPendientes() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: reprocesarComisionesPendientes,
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: queryKeys.comisiones.all });
      if (res.resueltas === 0) {
        notifyWarning(undefined, {
          title: "Ninguna comisión se pudo recalcular",
          description:
            "Revisa el motivo de cada pendiente. Una factura sin embarque asociado requiere revisión de Administración antes de calcular una comisión.",
        });
        return;
      }
      notifySuccess(undefined, {
        title: "Comisiones recalculadas",
        description: `${res.resueltas} de ${res.procesadas} comisiones quedaron recalculadas.`,
      });
    },
    onError: (error: Error) => {
      notifyError(undefined, {
        title: "No se pudo reprocesar comisiones",
        description: getErrorMessage(error),
        error,
        method: "REPROCESAR_COMISIONES",
      });
    },
  });
}
