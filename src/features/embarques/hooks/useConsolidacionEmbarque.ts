import { useQuery } from "@tanstack/react-query";
import { useOrgActiva } from "@/hooks/shared/useOrgActiva";
import { captureAuthDataScope } from "@/lib/auth/authOperationScope";
import { embarques } from "../queryKeys";
import { consultarConsolidacion } from "../services/consolidacion";

export function useConsolidacionEmbarque(org: string, id: string) {
  const { organizationId } = useOrgActiva();
  const scope = captureAuthDataScope();
  return useQuery({
    queryKey: embarques.consolidacion(org, id, scope.userId, scope.generation),
    enabled: !!org && org === organizationId, retry: false, gcTime: 0,
    queryFn: async () => {
      scope.assertCurrent();
      const datos = await consultarConsolidacion(org, id);
      scope.assertCurrent();
      return datos;
    },
  });
}
