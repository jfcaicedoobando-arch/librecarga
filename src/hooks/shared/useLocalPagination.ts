import { useMemo, useState } from "react";
import type { DataTablePagination } from "@/components/shared/dataTable/types";

const DEFAULT_PAGE_SIZE_OPTIONS = [15, 25, 50, 100];

/**
 * Paginación en memoria para listas/tablas que ya reciben el dataset completo
 * sin colisionar con query params de la URL.
 */
export function useLocalPagination<T>(
  items: readonly T[],
  defaultPageSize = 25,
  pageSizeOptions: number[] = DEFAULT_PAGE_SIZE_OPTIONS,
): { pageRows: T[]; pagination: DataTablePagination } {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(defaultPageSize);

  const totalPages = Math.max(1, Math.ceil(items.length / pageSize));
  const safePage = Math.min(page, totalPages);

  const pageRows = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return items.slice(start, start + pageSize);
  }, [items, safePage, pageSize]);

  const pagination = useMemo<DataTablePagination>(() => ({
    page: safePage,
    totalPages,
    onPageChange: (next) => setPage(Math.min(Math.max(1, next), totalPages)),
    pageSize,
    onPageSizeChange: (nextSize) => {
      setPageSize(nextSize);
      setPage(1);
    },
    pageSizeOptions,
    total: items.length,
    hideWhenSinglePage: true,
  }), [safePage, totalPages, pageSize, pageSizeOptions, items.length]);

  return { pageRows, pagination };
}
