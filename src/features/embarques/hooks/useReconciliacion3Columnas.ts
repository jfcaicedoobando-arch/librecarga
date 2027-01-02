import { useEmbarquePrivateScope } from "./useEmbarquePrivateScope";
/**
 * Hook: reconciliación a 3 columnas para un embarque (Fase 2).
 */
import { useQuery } from "@tanstack/react-query";
import {
  obtenerReconciliacion3Columnas,
  type ResultadoReconciliacion3C,
} from "@/features/embarques/services/reconciliacion3Columnas";
import type { UmbralesVarianza } from "@/lib/domain/versionadoCotizacion";
import { queryKeys } from "@/lib/query";

export function useReconciliacion3Columnas(
  embarqueId: string | undefined,
  umbrales?: UmbralesVarianza,
  complementaria = false,
) {
  const scope = useEmbarquePrivateScope();
  const key = queryKeys.embarques.reconciliacion3Columnas(embarqueId, umbrales, scope.key);
  return useQuery<ResultadoReconciliacion3C>({
    queryKey: complementaria ? [...key, "complementaria"] : key,
    queryFn: () => obtenerReconciliacion3Columnas(embarqueId as string, umbrales, complementaria),
    enabled: Boolean(embarqueId) && scope.staff,
    staleTime: 15_000,
  });
}
