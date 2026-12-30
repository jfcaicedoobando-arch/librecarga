import { useQuery } from "@tanstack/react-query";
import { fetchCxpAging, type CxpAgingRow } from "@/features/cxp/services/cxpAging";
import { useAgingPorMoneda, type AgingPorMoneda } from "@/hooks/shared/useAgingPorMoneda";
import { queryKeys } from "@/lib/query";
import { useOrgFilter } from "@/hooks/shared/useOrgFilter";

export interface UseCxpAgingResult extends AgingPorMoneda<CxpAgingRow> {
  data: CxpAgingRow[] | undefined;
  isLoading: boolean;
  error: unknown;
  refetch: () => void;
}

/**
 * QW3 — Aging CxP segmentado por moneda.
 * Devuelve las filas ya filtradas por la moneda activa (default: primera
 * moneda con saldo — típicamente MXN) y expone totales por moneda para KPIs.
 */
export function useCxpAging(fecha?: string): UseCxpAgingResult {
  const { organizationId } = useOrgFilter();
  const q = useQuery({
    queryKey: queryKeys.cxp.agingByOrg(fecha, organizationId),
    queryFn: () => fetchCxpAging(fecha, organizationId),
    staleTime: 60_000,
  });

  const porMoneda = useAgingPorMoneda(q.data);
  return {
    data: q.data,
    isLoading: q.isLoading,
    error: q.error,
    refetch: q.refetch,
    ...porMoneda,
  };
}
