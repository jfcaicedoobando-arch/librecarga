import { memo, useCallback, type KeyboardEvent, type MouseEvent } from "react";
import { cn } from "@/lib/utils";
import { flexRender } from "@tanstack/react-table";
import type { Row } from "@/components/shared/dataTable/tanstackTypes";
import { ALIGN_CLASS, type ColumnAlign } from "@/components/shared/dataTable/types";
import { isInteractiveDescendant } from "@/components/shared/dataTable/rowNav";
import "@/components/shared/dataTable/columnMeta";

interface VirtualRowProps<T extends object> {
  row: Row<T>;
  index: number;
  start: number;
  cellPad: string;
  gridTemplate: string;
  striped: boolean;
  hoverable: boolean;
  onRowClick?: (item: T) => void;
  onRowMouseEnter?: (item: T) => void;
  rowClassName?: (item: T) => string;
  measureRef: (el: HTMLElement | null) => void;
}

/**
 * Fila individual de `VirtualDataTable`. Recibe una `Row<T>` de TanStack y
 * delega cada celda en `flexRender`. No itera columnas manualmente — el
 * orden y la visibilidad los controla la instancia de tabla.
 *
 * Perf (9.1.3): el componente está envuelto en `React.memo` con comparador
 * superficial sobre las props que realmente afectan el render (row, start,
 * gridTemplate, cellPad, striped, hoverable). Al hacer scroll, el parent
 * re-renderiza con un nuevo `virtualItems`, pero las filas cuyo `start` e
 * `id` no cambiaron NO se re-montan. Para que la memo sea efectiva los
 * callers deben memoizar `onRowClick` y `rowClassName` (se pasan por
 * referencia).
 *
 * Los estilos en línea son dinámicos por diseño (posición calculada por el
 * virtualizer y plantilla de columnas): no se pueden expresar con clases.
 */
function VirtualRowInner<T extends object>({
  row, index, start, cellPad, gridTemplate,
  striped, hoverable, onRowClick, onRowMouseEnter, rowClassName, measureRef,
}: VirtualRowProps<T>) {
  const item = row.original;
  const zebra = striped && index % 2 === 1 ? "bg-muted/30" : "";
  const handleClick = useCallback((e: MouseEvent<HTMLDivElement>) => {
    if (onRowClick && !isInteractiveDescendant(e.target)) onRowClick(item);
  }, [onRowClick, item]);
  const handleKeyDown = useCallback((e: KeyboardEvent<HTMLDivElement>) => {
    if (
      onRowClick
      && !e.defaultPrevented
      && !isInteractiveDescendant(e.target)
      && (e.key === "Enter" || e.key === " ")
    ) {
      e.preventDefault();
      onRowClick(item);
    }
  }, [onRowClick, item]);
  return (
    <div
      ref={measureRef}
      data-index={index}
      role="row"
      tabIndex={onRowClick ? 0 : undefined}
      onMouseEnter={onRowMouseEnter ? () => onRowMouseEnter(item) : undefined}
      className={cn(
        "absolute top-0 left-0 w-full grid border-b last:border-b-0",
        zebra,
        hoverable && "hover:bg-accent/40",
        onRowClick && "cursor-pointer focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
        rowClassName?.(item),
      )}
      style={{
        transform: `translateY(${start}px)`,
        gridTemplateColumns: gridTemplate,
      }}
      onClick={onRowClick ? handleClick : undefined}
      onKeyDown={onRowClick ? handleKeyDown : undefined}
    >
      {row.getVisibleCells().map((cell) => {
        const meta = cell.column.columnDef.meta ?? {};
        const align: ColumnAlign = meta.align ?? "left";
        return (
          <div
            key={cell.id}
            className={cn("px-3 min-w-0", cellPad, ALIGN_CLASS[align], meta.className)}
            role="cell"
          >
            {flexRender(cell.column.columnDef.cell, cell.getContext())}
          </div>
        );
      })}
    </div>
  );
}

function areEqual<T extends object>(prev: VirtualRowProps<T>, next: VirtualRowProps<T>): boolean {
  return (
    prev.row === next.row &&
    prev.index === next.index &&
    prev.start === next.start &&
    prev.cellPad === next.cellPad &&
    prev.gridTemplate === next.gridTemplate &&
    prev.striped === next.striped &&
    prev.hoverable === next.hoverable &&
    prev.onRowClick === next.onRowClick &&
    prev.rowClassName === next.rowClassName &&
    prev.measureRef === next.measureRef
  );
}

// React.memo no preserva genéricos: casteo controlado al tipo público.
export const VirtualRow = memo(VirtualRowInner, areEqual) as <T extends object>(
  props: VirtualRowProps<T>,
) => ReturnType<typeof VirtualRowInner<T>>;
