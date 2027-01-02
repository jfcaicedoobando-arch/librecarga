import { useQuery, useQueryClient } from "@tanstack/react-query";
import { captureAuthDataScope } from "@/lib/auth/authOperationScope";
import { consultarSeguimientoAuditoria, type CambioSeguimientoAuditoria } from "../services/seguimientoAuditoria";

export function useSeguimientoAuditoria(embarque: string) {
  const scope = captureAuthDataScope();
  const queryClient = useQueryClient();
  const key = ["embarques", "seguimiento-auditoria", scope.organizationId, scope.userId, scope.generation, embarque];
  const query = useQuery({
    queryKey: key,
    enabled: !!scope.organizationId && !!scope.userId,
    queryFn: async () => {
      scope.assertCurrent();
      const datos = await consultarSeguimientoAuditoria(embarque);
      scope.assertCurrent();
      return datos;
    },
    retry: false,
    gcTime: 0,
  });

  async function guardarSeguimiento(cambio: CambioSeguimientoAuditoria) {
    scope.assertCurrent();
    const actualizado = await consultarSeguimientoAuditoria(embarque, cambio);
    scope.assertCurrent();
    queryClient.setQueryData(key, actualizado);
  }

  return { query, guardarSeguimiento, vigente: scope.isCurrent };
}
