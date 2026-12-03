import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useOrgFilter } from "@/hooks/shared/useOrgFilter";
import { notifyError, notifySuccess } from "@/lib/ui/appFeedback";
import { fetchDemorasBandeja } from "../services/demorasBandeja";
import { decidirDemora } from "../services/demorasAutorizacion";

export function useDemorasBandeja() {
  const { organizationId, orgListo } = useOrgFilter();
  const client = useQueryClient();
  const key = ["embarques", "demoras-bandeja", organizationId];
  const query = useQuery({
    queryKey: key,
    queryFn: () => fetchDemorasBandeja(organizationId as string),
    enabled: orgListo && Boolean(organizationId),
  });
  const mutation = useMutation({
    mutationFn: decidirDemora,
    onSuccess: (_d, input) => {
      notifySuccess(undefined, { title: input.decision === "autorizar" ? "Demora autorizada" : "Demora rechazada" });
      void client.invalidateQueries({ queryKey: ["embarques"] });
    },
    onError: (error) => {
      notifyError(undefined, { title: "No se pudo registrar la decisión", error });
      void query.refetch();
    },
  });
  return { query, mutation };
}
