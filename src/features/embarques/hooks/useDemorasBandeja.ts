import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useOrgFilter } from "@/hooks/shared/useOrgFilter";
import { notifyError, notifySuccess } from "@/lib/ui/appFeedback";
import { fetchAvanceDemoras, fetchDemorasBandeja } from "../services/demorasBandeja";
import { decidirDemora } from "../services/demorasAutorizacion";
import { embarques } from "../queryKeys";

export function useDemorasBandeja(filtro: Parameters<typeof fetchDemorasBandeja>[1]) {
  const { organizationId, orgListo } = useOrgFilter();
  const client = useQueryClient();
  const query = useQuery({
    queryKey: embarques.demorasBandeja(organizationId, filtro),
    queryFn: () => fetchDemorasBandeja(organizationId as string, filtro),
    enabled: orgListo && Boolean(organizationId),
  });
  const resumen = useQuery({
    queryKey: embarques.demorasAvance(organizationId),
    queryFn: () => fetchAvanceDemoras(organizationId as string),
    enabled: orgListo && Boolean(organizationId),
  });
  const mutation = useMutation({
    mutationFn: decidirDemora,
    onSuccess: (_d, input) => {
      notifySuccess(undefined, { title: input.decision === "autorizar" ? "Demora autorizada" : "Demora rechazada" });
      void client.invalidateQueries({ queryKey: embarques.all });
      void client.invalidateQueries({ queryKey: embarques.singleRoot });
      void client.invalidateQueries({ queryKey: embarques.conceptosCosto() });
      void client.invalidateQueries({ queryKey: embarques.conceptosVenta() });
    },
    onError: (error) => {
      notifyError(undefined, { title: (error as { code?: string }).code === "40001"
        ? "La demora cambió. Revisa los datos actualizados antes de decidir."
        : "No se pudo registrar la decisión", error });
      void query.refetch();
    },
  });
  return { query, resumen, mutation };
}
