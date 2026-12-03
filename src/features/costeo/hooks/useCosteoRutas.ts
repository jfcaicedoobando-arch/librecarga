import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query";
import { useOrganization } from "@/lib/contexts/OrganizationContext";
import { notifyError, notifySuccess } from "@/lib/ui/appFeedback";
import {
  fetchCosteoRutas,
  insertCosteoRuta,
  deleteCosteoRuta,
  CosteoRutaDuplicadaError,
  type CosteoRutaInput,
} from "@/features/costeo/services/rutas";
import { mensajeErrorCosteo } from "@/features/costeo/utils/mensajeErrorCosteo";



export function useCosteoRutas() {
  const { organizationId } = useOrganization();
  return useQuery({
    queryKey: queryKeys.costeo.rutas.list(organizationId),
    queryFn: () => fetchCosteoRutas(organizationId!),
    enabled: !!organizationId,
    staleTime: 5 * 60 * 1000,
  });
}

export function useCosteoRutaMutations() {
  const queryClient = useQueryClient();
  const { organizationId } = useOrganization();
  const invalidate = () => queryClient.invalidateQueries({ queryKey: queryKeys.costeo.rutas.all });

  const crear = useMutation({
    // R-03: sin organización resuelta el insert viajaba con `organization_id`
    // nulo y el servidor respondía un error críptico; se corta antes.
    mutationFn: (input: CosteoRutaInput) => {
      if (!organizationId) {
        throw new Error("No se pudo determinar tu organización. Recarga la página e intenta de nuevo.");
      }
      return insertCosteoRuta(organizationId, input);
    },
    onSuccess: () => { invalidate(); notifySuccess(undefined, { title: "Ruta agregada" }); },
    onError: (e: Error) => notifyError(undefined, { title: e instanceof CosteoRutaDuplicadaError ? "Ruta duplicada" : "Error al agregar",
      description: mensajeErrorCosteo(e), error: e, method: "FEATURES_COSTEO_HOOKS_USECOSTEORUTAS_1" }),
  });
  const eliminar = useMutation({
    mutationFn: (id: string) => deleteCosteoRuta(id),
    onSuccess: () => { invalidate(); notifySuccess(undefined, { title: "Ruta eliminada" }); },
    onError: (e: Error) => notifyError(undefined, { title: "Error al eliminar", description: mensajeErrorCosteo(e), error: e, method: "FEATURES_COSTEO_HOOKS_USECOSTEORUTAS_2" }),
  });
  return { crear, eliminar };
}
