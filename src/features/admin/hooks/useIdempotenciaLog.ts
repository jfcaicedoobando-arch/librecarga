/**
 * Hook controller para `pages/admin/Idempotencia.tsx`. Encapsula la lectura
 * del log de idempotencia y el filtro por función. Extraído en v12.95.10
 * (Auditoría Paso 3).
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { listIdempotencyLog, type IdempotenciaRow } from "@/features/admin/services";
import { idempotenciaLogPagina } from "@/features/admin/queryKeys";

export type FnFilter =
  | "todos"
  | "crear_embarque_completo"
  | "duplicar_embarque_completo"
  | "consolidar_proformas"
  | "marcar_proforma_facturada"
  | "actualizar_embarque_completo"
  | "avanzar_estado_embarque"
  | "actualizar_cotizacion_costos"
  | "upload_documento_embarque";

export const IDEMPOTENCIA_PAGE_SIZE = 50;

export function useIdempotenciaLog(enabled: boolean) {
  const [filtroFn, setFiltroFnState] = useState<FnFilter>("todos");
  const [page, setPage] = useState(0);

  const setFiltroFn = (next: FnFilter) => {
    setFiltroFnState(next);
    setPage(0);
  };

  const { data, isLoading, isFetching, isError, refetch } = useQuery({
    queryKey: idempotenciaLogPagina(page),
    queryFn: () => listIdempotencyLog(IDEMPOTENCIA_PAGE_SIZE, page * IDEMPOTENCIA_PAGE_SIZE),
    enabled,
  });

  const paginaCruda = data ?? [];
  const rows: IdempotenciaRow[] = paginaCruda.filter(
    (r) => filtroFn === "todos" || r.fn === filtroFn,
  );

  const totalCreados = rows.filter((r) => !r.pending && r.hits === 0).length;
  const totalCacheados = rows.filter((r) => !r.pending && r.hits > 0).length;
  const totalDuplicadosBloqueados = rows.reduce((s, r) => s + r.hits, 0);

  return {
    filtroFn,
    setFiltroFn,
    page,
    setPage,
    pageSize: IDEMPOTENCIA_PAGE_SIZE,
    hasNextPage: paginaCruda.length === IDEMPOTENCIA_PAGE_SIZE,
    rows,
    isLoading,
    isError,
    isFetching,
    refetch,
    totales: { totalCreados, totalCacheados, totalDuplicadosBloqueados },
  };
}
