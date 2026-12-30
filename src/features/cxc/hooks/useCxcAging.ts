import { useQuery } from "@tanstack/react-query";
import { fetchCxcAging, type CxcAgingRow } from "@/features/cxc/services/cxcAging";
import { useAgingPorMoneda, type AgingPorMoneda } from "@/hooks/shared/useAgingPorMoneda";
import { queryKeys } from "@/lib/query";
import { useOrgFilter } from "@/hooks/shared/useOrgFilter";

export interface UseCxcAgingResult extends AgingPorMoneda<CxcAgingRow> {
  data: CxcAgingRow[] | undefined;
  isLoading: boolean;
  isFetching: boolean;
  isError: boolean;
  error: unknown;
  refetch: () => void;
}

/**
 * Aging de CxC segmentado por moneda y calculado a una fecha de corte.
 * Devuelve las filas ya filtradas por la moneda activa.
 */
export function useCxcAging(fecha?: string): UseCxcAgingResult {
  const { organizationId } = useOrgFilter();
  const q = useQuery({
    queryKey: queryKeys.cxc.aging(fecha, organizationId),
    queryFn: () => fetchCxcAging(fecha, organizationId),
    // PERF (auditoría 2026-08-18, hallazgo #3): `cxc_aging_clientes` agrega toda
    // la cartera en cada corrida (~200 ms). El aging es un reporte a fecha de
    // corte, no un dato de segundo a segundo: 5 min de frescura basta y evita
    // recalcularlo cada vez que el usuario vuelve a la pestaña.
    staleTime: 5 * 60_000,
  });

  const porMoneda = useAgingPorMoneda(q.data);
  return {
    data: q.data,
    isLoading: q.isLoading,
    isFetching: q.isFetching,
    isError: q.isError,
    error: q.error,
    refetch: q.refetch,
    ...porMoneda,
  };
}
