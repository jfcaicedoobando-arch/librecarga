import { useQuery } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query";
import { fetchAmbienteEmision } from "@/features/facturacion/services/datosFiscalesCliente";

export type AmbienteEmision = "sandbox" | "live" | null | undefined;

export function useAmbienteEmision(organizationId: string | null | undefined, enabled = true) {
  return useQuery({
    queryKey: queryKeys.facturacion.ambienteEmision(organizationId),
    enabled: enabled && Boolean(organizationId),
    queryFn: () => fetchAmbienteEmision(organizationId!) as Promise<AmbienteEmision>,
    staleTime: 0,
  });
}
