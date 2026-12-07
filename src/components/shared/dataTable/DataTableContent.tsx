import React from "react";
import type { Table as TanstackTable } from "@/components/shared/dataTable/tanstackTypes";
import type { LucideIcon } from "lucide-react";
import { Table, TableFooter } from "@/components/ui/table";
import { DataTableHeaderRow } from "@/components/shared/dataTable/DataTableHeaderRow";
import { DataTableBody } from "@/components/shared/dataTable/DataTableBody";
import { useHorizontalScrollEdges } from "@/components/shared/dataTable/useHorizontalScrollEdges";
import { HorizontalScrollFades } from "@/components/shared/dataTable/HorizontalScrollFades";
import type { TableDensity } from "@/components/shared/dataTable/types";
import "@/components/shared/dataTable/columnMeta";
import { cn } from "@/lib/utils";

interface DataTableContentProps<T extends object> {
  table: TanstackTable<T>;
  tableClassName: string;
  scrollClassName?: string;
  striped: boolean;
  bordered: boolean;
  hoverable: boolean;
  stickyHeader: boolean;
  density: TableDensity;
  isLoading: boolean;
  skeletonRows: number;
  emptyMessage: string;
  emptyHint?: string;
  emptyIcon?: React.ReactNode | LucideIcon;
  emptyState?: React.ReactNode;
  rowClassName?: (item: T) => string;
  onRowClick?: (item: T) => void;
  onRowMouseEnter?: (item: T) => void;
  getRowHref?: (item: T) => string | null;
  getRowAriaLabel?: (item: T) => string;
  /** Ver DataTableBody: clic en fila alterna selección en vez de navegar. */
  selectionMode?: boolean;
  renderedFooter: React.ReactNode;
  showFooter: boolean;
  onHorizontalOverflowChange?: (overflowing: boolean) => void;
}

export function DataTableContent<T extends object>(props: DataTableContentProps<T>) {
  const {
    table, tableClassName, striped, bordered, hoverable, stickyHeader, scrollClassName,
    density, isLoading, skeletonRows, emptyMessage, emptyHint, emptyIcon,
    emptyState, rowClassName, onRowClick, onRowMouseEnter, getRowHref,
    getRowAriaLabel, selectionMode, renderedFooter, showFooter,
    onHorizontalOverflowChange,
  } = props;

  const { ref: scrollRef, atStart, atEnd, overflowing } = useHorizontalScrollEdges<HTMLDivElement>();
  const hasStickyRight = table.getVisibleLeafColumns().some((col) => col.columnDef.meta?.stickyRight);
  const scrollLabel = overflowing ? "Tabla con desplazamiento horizontal"
    : scrollClassName ? "Tabla con desplazamiento" : undefined;

  React.useEffect(() => {
    onHorizontalOverflowChange?.(overflowing);
  }, [onHorizontalOverflowChange, overflowing]);

  // VT-18: sin filas (y fuera de carga) el thead quedaba "flotando" sobre el
  // empty state y parecía una tabla rota — se oculta hasta que haya datos.
  const showHeader = isLoading || table.getRowModel().rows.length > 0;

  return (
    <div>
      {overflowing && (
        <p role="status" className="border-b px-4 py-2 text-label text-muted-foreground">
          Desplaza horizontalmente para consultar las demás columnas.
        </p>
      )}
      <div className="relative">
        <div
          ref={scrollRef}
          data-testid="datatable-scroll"
          role={scrollLabel ? "region" : undefined}
          aria-label={scrollLabel}
          tabIndex={scrollLabel ? 0 : undefined}
          /* E-3 (auditoría visual 2026-08-24): colchón derecho para que la última
             columna (p. ej. ESTADO) no quede a ras del borde bajo el degradado. */
          className={cn(
            "relative w-full overflow-x-auto rounded-md [scrollbar-width:thin] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
            !hasStickyRight && "pr-2",
            scrollClassName,
          )}
        >

        <Table className={tableClassName} wrapperClassName="overflow-visible">
          {showHeader && (
            <DataTableHeaderRow table={table} striped={striped} bordered={bordered} stickyHeader={stickyHeader} />
          )}
          <DataTableBody
            table={table}
            isLoading={isLoading}
            skeletonRows={skeletonRows}
            density={density}
            striped={striped}
            hoverable={hoverable}
            bordered={bordered}
            emptyMessage={emptyMessage}
            emptyHint={emptyHint}
            emptyIcon={emptyIcon}
            emptyState={emptyState}
            rowClassName={rowClassName}
            onRowClick={onRowClick}
            onRowMouseEnter={onRowMouseEnter}
            getRowHref={getRowHref}
            getRowAriaLabel={getRowAriaLabel}
            selectionMode={selectionMode}
          />
          {showFooter && <TableFooter>{renderedFooter}</TableFooter>}
        </Table>
      </div>
        <HorizontalScrollFades overflowing={overflowing} atStart={atStart} atEnd={atEnd} />
      </div>
    </div>
  );
}
