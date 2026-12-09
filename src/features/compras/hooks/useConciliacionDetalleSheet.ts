import { useQuery } from "@tanstack/react-query";
import { compras } from "../queryKeys";
import {
  fetchPartidasHuerfanasCount,
  fetchReconciliacionEmbarque,
} from "@/features/embarques/services/reconciliacionCostos";

/**
 * Consultas del panel lateral de detalle en `/compras/conciliacion`:
 * partidas cotizado vs real y conteo de partidas sin vínculo válido.
 */
export function useConciliacionDetalleSheet(embarqueId: string | null) {
  const { data: filas = [], isLoading, error, refetch } = useQuery({
    queryKey: compras.conciliacionDetalle(embarqueId),
    queryFn: () => fetchReconciliacionEmbarque(embarqueId as string),
    enabled: Boolean(embarqueId),
    staleTime: 30_000,
  });

  const { data: huerfanas, isLoading: huerfanasCargando, isError: huerfanasError } = useQuery({
    queryKey: compras.conciliacionHuerfanas(embarqueId),
    queryFn: () => fetchPartidasHuerfanasCount(embarqueId as string),
    enabled: Boolean(embarqueId),
    staleTime: 30_000,
  });

  return { filas, isLoading, error, refetch, huerfanas, huerfanasCargando, huerfanasError };
}
