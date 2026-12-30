import { useQuery } from "@tanstack/react-query";
import { captureAuthDataScope } from "@/lib/auth/authOperationScope";
import { facturacion } from "../queryKeys";
import { consultarFacturasHistoricas } from "../services/facturasHistoricas";

export function useFacturasHistoricas(cliente: string, empresa: string) {
  const scope = captureAuthDataScope();
  return useQuery({
    queryKey: facturacion.historicas(scope.organizationId, scope.userId, scope.generation, cliente),
    enabled: !!scope.userId && !!empresa && scope.organizationId === empresa && !!cliente,
    queryFn: async () => {
      scope.assertCurrent();
      const fichas = await consultarFacturasHistoricas(cliente);
      scope.assertCurrent();
      return fichas;
    },
    retry: false,
  });
}
