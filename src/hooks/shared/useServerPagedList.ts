/**
 * Sincroniza filtros, fechas, orden y paginación con la URL mediante nuqs.
 * El fetcher recibe ese estado y devuelve `{ rows, count }` para la página
 * solicitada, incluso si debe paginar en memoria un RPC sin soporte de rangos.
 * Cada listado puede ajustar los reintentos y metadatos de su consulta.
 */
import { useCallback, useMemo } from "react";
import { useQuery, type QueryKey, type UseQueryOptions } from "@tanstack/react-query";
import { useQueryState, parseAsString, parseAsStringLiteral } from "nuqs";
import { useTableFilters, type UseTableFiltersOpts } from "@/hooks/shared/useTableFilters";
import { useDebouncedValue } from "@/lib/hooks/useDebouncedValue";
import type { SortDir, DataTablePagination } from "@/components/shared/dataTable/types";

const PAGE_SIZE_OPTIONS = [10, 20, 50, 100];

export interface ServerPagedFetcherArgs<TFilters extends Record<string, string>> {
  search: string;
  filters: TFilters;
  dateFrom: string;
  dateTo: string;
  sortKey: string | null;
  sortDir: SortDir;
  /** Rango 0-indexed `[from, to]` inclusivo para `.range(from, to)` de Supabase. */
  range: { from: number; to: number };
  page: number;
  pageSize: number;
}

export interface ServerPagedResult<TRow> {
  rows: TRow[];
  count: number;
}

export interface UseServerPagedListOpts<TRow, TFilters extends Record<string, string>>
  extends UseTableFiltersOpts<TFilters> {
  /** Prefijo de queryKey (se concatena con todo el estado). */
  queryKey: QueryKey;
  fetcher: (args: ServerPagedFetcherArgs<TFilters>) => Promise<ServerPagedResult<TRow>>;
  defaultSort?: { key: string; dir: SortDir };
  /** Sort keys válidos (whitelist) — evita inyecciones y ensuring server contract. */
  sortableKeys?: readonly string[];
  staleTime?: number;
  enabled?: boolean;
  /** Sólo para listados con manejo propio de fallos. Omitir conserva la política del cliente. */
  queryOptions?: Pick<UseQueryOptions, "retry" | "meta">;
}

function useUrlSort(sortableKeys: readonly string[] | undefined, defaultSort?: { key: string; dir: SortDir }) {
  const parser = sortableKeys && sortableKeys.length
    ? parseAsStringLiteral(sortableKeys).withDefault(defaultSort?.key ?? sortableKeys[0])
    : parseAsString.withDefault(defaultSort?.key ?? "");
  const [sortKeyRaw, setSortKeyRaw] = useQueryState("sort", parser);
  const [sortDirRaw, setSortDirRaw] = useQueryState(
    "dir",
    parseAsStringLiteral(["asc", "desc"] as const).withDefault(defaultSort?.dir ?? "desc"),
  );
  const sortKey = (sortKeyRaw || defaultSort?.key || null) as string | null;
  const sortDir = (sortDirRaw as SortDir) ?? (defaultSort?.dir ?? "desc");
  const setSort = useCallback(
    (key: string | null, dir: SortDir) => {
      const isDefaultKey = key === (defaultSort?.key ?? null);
      const isDefaultDir = dir === (defaultSort?.dir ?? "desc");
      setSortKeyRaw(!key || isDefaultKey ? null : key);
      setSortDirRaw(isDefaultDir ? null : dir);
    },
    [defaultSort, setSortKeyRaw, setSortDirRaw],
  );
  return { sortKey, sortDir, setSort };
}

export function useServerPagedList<
  TRow,
  TFilters extends Record<string, string> = Record<string, string>,
>({
  queryKey,
  fetcher,
  defaultFilters,
  filterLabels,
  defaultPageSize,
  pageSizeOptions = PAGE_SIZE_OPTIONS,
  defaultSort,
  sortableKeys,
  staleTime = 30_000,
  enabled = true,
  queryOptions,
}: UseServerPagedListOpts<TRow, TFilters>) {
  const filtersState = useTableFilters<TFilters>({
    defaultFilters,
    filterLabels,
    defaultPageSize,
    pageSizeOptions,
  });

  const { sortKey, sortDir, setSort } = useUrlSort(sortableKeys, defaultSort);

  // Ola C · #14: la búsqueda dispara una consulta al servidor por cada tecla.
  // Analogía: en vez de preguntar al almacén con cada letra, esperamos a que
  // el usuario termine de teclear (350 ms).
  const searchDebounced = useDebouncedValue(filtersState.search, 350);

  const from = filtersState.page * filtersState.pageSize;
  const to = from + filtersState.pageSize - 1;

  const fetchArgs: ServerPagedFetcherArgs<TFilters> = {
    search: searchDebounced,
    filters: filtersState.filters,
    dateFrom: filtersState.dateFrom,
    dateTo: filtersState.dateTo,
    sortKey,
    sortDir,
    range: { from, to },
    page: filtersState.page,
    pageSize: filtersState.pageSize,
  };

  // Composición genérica de la key base (provista por el caller vía factory
  // de su dominio) con el estado de filtros/orden/paginación. Se calcula en
  // variable para que el `Property` de `queryKey` sea un Identifier y no un
  // ArrayExpression inline (guardrail `no-restricted-syntax`).
  const fullQueryKey: QueryKey = [
    ...queryKey,
    searchDebounced,
    filtersState.filters,
    filtersState.dateFrom,
    filtersState.dateTo,
    sortKey,
    sortDir,
    filtersState.page,
    filtersState.pageSize,
  ];

  const query = useQuery({
    ...queryOptions,
    queryKey: fullQueryKey,
    queryFn: () => fetcher(fetchArgs),
    staleTime,
    enabled,
    placeholderData: (prev) => prev,
  });

  const rows = query.data?.rows ?? [];
  const count = query.data?.count ?? 0;
  const totalPages = Math.max(1, Math.ceil(count / filtersState.pageSize));

  const pagination = useMemo<DataTablePagination>(
    () => ({
      page: filtersState.page,
      totalPages,
      onPageChange: filtersState.setPage,
      pageSize: filtersState.pageSize,
      onPageSizeChange: filtersState.setPageSize,
      pageSizeOptions: [...pageSizeOptions],
      total: count,
    }),
    [filtersState.page, filtersState.pageSize, filtersState.setPage, filtersState.setPageSize, totalPages, count, pageSizeOptions],
  );

  return {
    // Datos
    rows,
    count,
    totalPages,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    /**
     * `true` cuando se muestran las filas de la consulta ANTERIOR mientras
     * llega la nueva (p. ej. al cambiar de pestaña Clientes → Prospectos).
     * La UI debe pintar esqueleto para no operar sobre filas de otro segmento.
     */
    isPlaceholderData: query.isPlaceholderData,
    /**
     * P2-4: la vista NO corresponde a los filtros actuales — filas de la
     * consulta anterior (placeholder) o búsqueda aún en debounce (350 ms).
     * Las rutas deben ocultar esas filas y mostrar "Actualizando…".
     */
    isStaleView: query.isPlaceholderData || searchDebounced !== filtersState.search,
    error: query.error,
    refetch: query.refetch,
    // Estado de filtros/orden (para armar barra y columnas)
    ...filtersState,
    sortKey,
    sortDir,
    setSort,
    controlledSort: { key: sortKey, dir: sortDir },
    // Para pasar directo al `<DataTable pagination={...}>`
    pagination,
  };
}
