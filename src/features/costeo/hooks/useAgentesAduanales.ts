import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useOrganization } from "@/lib/contexts/OrganizationContext";
import { notifyError, notifySuccess } from "@/lib/ui/appFeedback";
import { queryKeys } from "@/lib/query";
import {
  fetchAgentesAduanales,
  insertAgenteAduanal,
  updateAgenteAduanal,
  type AgenteAduanalInput,
} from "@/features/costeo/services/agentesAduanales";
import { mensajeErrorCosteo } from "@/features/costeo/utils/mensajeErrorCosteo";

export function useAgentesAduanales() {
  const { organizationId } = useOrganization();
  return useQuery({
    queryKey: queryKeys.costeo.agentesAduanales.list(organizationId),
    queryFn: () => fetchAgentesAduanales(organizationId!),
    enabled: !!organizationId,
    staleTime: 5 * 60 * 1000,
  });
}

/** Patente repetida dentro de la empresa (índice único) → mensaje claro. */
function mensaje(e: Error): string {
  return (e as { code?: string }).code === "23505"
    ? "Ya existe un agente aduanal con esa patente."
    : mensajeErrorCosteo(e);
}

export function useAgenteAduanalMutations() {
  const queryClient = useQueryClient();
  const { organizationId } = useOrganization();
  const invalidate = () => queryClient.invalidateQueries({ queryKey: queryKeys.costeo.agentesAduanales.all });

  const crear = useMutation({
    mutationFn: (input: AgenteAduanalInput) => insertAgenteAduanal(organizationId!, input),
    onSuccess: () => {
      void invalidate();
      notifySuccess(undefined, { title: "Agente aduanal agregado" });
    },
    onError: (e: Error) =>
      notifyError(undefined, { title: "Error al agregar", description: mensaje(e), error: e, method: "FEATURES_COSTEO_HOOKS_USEAGENTESADUANALES_1" }),
  });

  const actualizar = useMutation({
    mutationFn: ({ id, input }: { id: string; input: AgenteAduanalInput }) => updateAgenteAduanal(id, input),
    onSuccess: () => {
      void invalidate();
      notifySuccess(undefined, { title: "Agente aduanal actualizado" });
    },
    onError: (e: Error) =>
      notifyError(undefined, { title: "Error al actualizar", description: mensaje(e), error: e, method: "FEATURES_COSTEO_HOOKS_USEAGENTESADUANALES_2" }),
  });

  return { crear, actualizar };
}
