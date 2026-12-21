/**
 * Hooks de comisiones: devengadas + KPIs.
 */
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query";
import {
  fetchComisionesDevengadas,
  fetchComisionesKpiRows,
  fetchLiquidadoMxnPorMes,
  calcularKPIsComisiones,
  type FetchComisionesFiltros,
} from "@/features/comisiones/services";

export function useComisionesDevengadas(filtros: FetchComisionesFiltros = {}) {
  // SAFE: filtros se desestructura en primitivos antes del useMemo para evitar
  // dependencias inestables y satisfacer react-hooks/exhaustive-deps.
  const key = useMemo(
    () => ({ vendedora_id: filtros.vendedora_id, estado: filtros.estado, periodo: filtros.periodo }),
    [filtros.vendedora_id, filtros.estado, filtros.periodo],
  );
  const q = useQuery({
    queryKey: queryKeys.comisiones.devengadas(key),
    queryFn: () => fetchComisionesDevengadas(filtros),
    staleTime: 30_000,
  });

  // BL-7: el KPI "liquidado del mes" se lee de las liquidaciones pagadas en el
  // mes (`fecha_pago`), no del devengo de las comisiones.
  const periodo = filtros.periodo;
  const vendedoraId = filtros.vendedora_id === "todas" ? undefined : filtros.vendedora_id;
  const liquidado = useQuery({
    queryKey: queryKeys.comisiones.liquidaciones({
      liquidadoMes: periodo ?? "actual",
      ...(vendedoraId ? { vendedora_id: vendedoraId } : {}),
    }),
    queryFn: () => fetchLiquidadoMxnPorMes(periodo, vendedoraId),
    staleTime: 30_000,
  });

  // Hallazgo 6: el KPI se mide contra el periodo consultado, no contra hoy.
  // Defecto 3: los KPIs leen todas las filas (3 columnas) sin filtrar por
  // periodo ni estado para que pendiente_liquidar_mxn y por_recuperar_mxn no se
  // oculten; calcularKPIsComisiones acota devengado_mes_mxn al periodo.
  const kpiKey = useMemo(
    () => ({ vendedora_id: filtros.vendedora_id, kpis: true }),
    [filtros.vendedora_id],
  );
  const kpiRows = useQuery({
    queryKey: queryKeys.comisiones.devengadas(kpiKey),
    queryFn: () => fetchComisionesKpiRows({ vendedora_id: filtros.vendedora_id }),
    staleTime: 30_000,
  });

  const base = useMemo(
    () => kpiRows.data ? calcularKPIsComisiones(kpiRows.data, periodo) : null,
    [kpiRows.data, periodo],
  );
  const kpis = useMemo(
    () => base && liquidado.data !== undefined
      ? { ...base, liquidado_mes_mxn: liquidado.data }
      : null,
    [base, liquidado.data],
  );
  return {
    ...q,
    kpis,
    kpisLoading: kpiRows.isPending || liquidado.isPending,
    kpisError: kpiRows.isError || liquidado.isError,
    refetchKpis: () => Promise.all([kpiRows.refetch(), liquidado.refetch()]),
  };
}
