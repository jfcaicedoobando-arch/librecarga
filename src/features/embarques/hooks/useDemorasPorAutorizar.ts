import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useOrgFilter } from "@/hooks/shared/useOrgFilter";
import { notifyError, notifySuccess } from "@/lib/ui/appFeedback";
import { demorasPendientes } from "../domain/demorasAutorizacion";
import { decidirDemora, fetchDemorasPendientes } from "../services/demorasAutorizacion";
import { embarques } from "../queryKeys";

export function useDemorasPorAutorizar(embarqueId: string) {
  const { organizationId, orgListo } = useOrgFilter();
  const client = useQueryClient();
  const query = useQuery({
    queryKey: embarques.demorasPorAutorizar(organizationId, embarqueId),
    queryFn: async () => {
      const { costos, ventas } = await fetchDemorasPendientes(embarqueId);
      return demorasPendientes(costos, ventas);
    },
    enabled: orgListo && Boolean(embarqueId),
  });
  const mutation = useMutation({
    mutationFn: decidirDemora,
    onSuccess: (_data, input) => {
      notifySuccess(undefined, { title: input.decision === "autorizar" ? "Demora autorizada" : "Demora rechazada" });
      void client.invalidateQueries({ queryKey: embarques.demorasPorAutorizar(organizationId, embarqueId) });
      void client.invalidateQueries({ queryKey: embarques.demorasBandeja(organizationId, undefined).slice(0, 2) });
      void client.invalidateQueries({ queryKey: embarques.conceptosCosto(embarqueId) });
      void client.invalidateQueries({ queryKey: embarques.conceptosVenta(embarqueId) });
      void client.invalidateQueries({ queryKey: embarques.full(embarqueId) });
      void client.invalidateQueries({ queryKey: embarques.single(embarqueId) });
      void client.invalidateQueries({ queryKey: embarques.reconciliacion(embarqueId) });
      void client.invalidateQueries({ queryKey: embarques.reconciliacion3cRoot(embarqueId) });
      void client.invalidateQueries({ queryKey: embarques.alertasResumenRoot });
    },
    onError: (error) => {
      notifyError(undefined, { title: (error as { code?: string }).code === "40001"
        ? "La demora cambió. Revisa los datos actualizados antes de decidir."
        : "No se pudo registrar la decisión", error });
      void query.refetch();
    },
  });
  return { query, mutation };
}
