/**
 * Una fila de `DataTableBody`. Se extrajo del cuerpo de la tabla para respetar
 * el límite de complejidad ciclomática (ESLint 16) y mantener el body legible.
 */
import { flexRender } from "@tanstack/react-table";
import type { ReactNode } from "react";
import type { Cell, Row } from "@/components/shared/dataTable/tanstackTypes";
import { Link, type NavigateFunction } from "react-router";
import { TableCell, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { ALIGN_CLASS, type ColumnAlign } from "./types";
import {
  buildRowAuxClickHandler,
  buildRowClickHandler,
  buildRowKeyDownHandler,
  type RowBehavior,
} from "./rowHandlers";
import { handleRowLinkAuxClick, handleRowLinkClick, handleRowLinkKeyDown } from "./rowNav";
import "./columnMeta";

const STICKY_LEFT = "sticky left-0 z-sticky bg-background border-r border-border/60";
const STICKY_RIGHT = "sticky right-0 z-sticky bg-background border-l border-border/60";
const STICKY_HOVER = "[tr:hover_&]:bg-[color-mix(in_srgb,hsl(var(--primary))_5%,hsl(var(--background)))]";
const ROW_ACTION_CLASS =
  "sr-only focus:not-sr-only focus:mr-1.5 focus:inline-flex focus:items-center focus:rounded-sm focus:bg-primary focus:px-1.5 focus:py-0.5 focus:text-label focus:font-medium focus:text-primary-foreground focus:outline-hidden focus:ring-2 focus:ring-ring";

interface Props<T extends object> {
  row: Row<T>;
  cellPad: string;
  borderCell: string;
  striped: boolean;
  hoverable: boolean;
  selectionMode: boolean;
  navigate: NavigateFunction;
  rowClassName?: (item: T) => string;
  onRowClick?: (item: T) => void;
  onRowMouseEnter?: (item: T) => void;
  getRowHref?: (item: T) => string | null;
  getRowAriaLabel?: (item: T) => string;
}

export function DataTableRow<T extends object>({
  row, cellPad, borderCell, striped, hoverable, selectionMode, navigate,
  rowClassName, onRowClick, onRowMouseEnter, getRowHref, getRowAriaLabel,
}: Props<T>) {
  const item = row.original;
  const seleccionable = selectionMode && row.getCanSelect();
  const href = seleccionable ? null : (getRowHref?.(item) ?? null);
  const navigable = !!href;
  const hasCallback = !!onRowClick && !seleccionable;
  const clickable = navigable || hasCallback || seleccionable;
  const cells = row.getVisibleCells();
  const firstDataCellId = cells.find((c) => c.column.id !== "__select")?.id;

  const behavior: RowBehavior<T> = {
    item, href, seleccionable, navigable, navigate, onRowClick,
    toggleSelected: () => row.toggleSelected(!row.getIsSelected()),
  };

  const actionLabel = getRowAriaLabel?.(item) ?? (navigable ? "Ver detalle" : "Abrir detalle");
  const rowAction = buildRowAction({
    href,
    navigable,
    hasCallback,
    actionLabel,
    navigate,
    onActivate: () => onRowClick?.(item),
  });

  return (
    <TableRow
      className={cn(rowClasses({ clickable, striped, hoverable }), rowClassName?.(item))}
      aria-selected={seleccionable ? row.getIsSelected() : undefined}
      onClick={buildRowClickHandler(behavior)}
      onKeyDown={seleccionable ? buildRowKeyDownHandler(behavior) : undefined}
      onAuxClick={buildRowAuxClickHandler(behavior)}
      onMouseEnter={onRowMouseEnter ? () => onRowMouseEnter(item) : undefined}
    >
      {cells.map((cell) => (
        <DataTableCell
          key={cell.id}
          cell={cell}
          cellPad={cellPad}
          borderCell={borderCell}
          striped={striped}
          hoverable={hoverable}
          rowAction={cell.id === firstDataCellId ? rowAction : undefined}
        />
      ))}
    </TableRow>
  );
}

function buildRowAction({
  href, navigable, hasCallback, actionLabel, navigate, onActivate,
}: {
  href: string | null;
  navigable: boolean;
  hasCallback: boolean;
  actionLabel: string;
  navigate: NavigateFunction;
  onActivate: () => void;
}): ReactNode {
  if (navigable && href) {
    return (
      <Link
        to={href}
        tabIndex={0}
        aria-label={actionLabel}
        onClick={(e) => handleRowLinkClick(e, { href, navigate })}
        onAuxClick={(e) => handleRowLinkAuxClick(e, href)}
        onKeyDown={(e) => handleRowLinkKeyDown(e, { href, navigate })}
        className={ROW_ACTION_CLASS}
      >
        Ver detalle
      </Link>
    );
  }
  if (hasCallback) {
    return (
      <button
        type="button"
        tabIndex={0}
        aria-label={actionLabel}
        onClick={(e) => {
          e.stopPropagation();
          onActivate();
        }}
        className={ROW_ACTION_CLASS}
      >
        Abrir detalle
      </button>
    );
  }
  return null;
}

interface RowClassArgs {
  clickable: boolean;
  striped: boolean;
  hoverable: boolean;
}

function rowClasses({ clickable, striped, hoverable }: RowClassArgs) {
  return cn(
    clickable && "cursor-pointer",
    !striped && "even:bg-transparent",
    !hoverable && "hover:bg-transparent",
  );
}

function DataTableCell<T extends object>({
  cell, cellPad, borderCell, striped, hoverable, rowAction,
}: {
  cell: Cell<T, unknown>;
  cellPad: string;
  borderCell: string;
  striped: boolean;
  hoverable: boolean;
  rowAction?: ReactNode;
}) {
  const meta = cell.column.columnDef.meta ?? {};
  const align: ColumnAlign = meta.align ?? "left";
  const isSticky = !!(meta.sticky || meta.stickyRight);
  const stickyStripClass = isSticky && striped
    ? hoverable
      ? "[tr:nth-child(even):not(:hover)_&]:bg-muted"
      : "[tr:nth-child(even)_&]:bg-muted"
    : undefined;
  return (
    <TableCell
      className={cn(
        meta.width, cellPad, ALIGN_CLASS[align], borderCell, meta.className,
        meta.sticky && STICKY_LEFT,
        meta.stickyRight && STICKY_RIGHT,
        stickyStripClass,
        isSticky && hoverable && STICKY_HOVER,
      )}
    >
      {rowAction}
      {flexRender(cell.column.columnDef.cell, cell.getContext())}
    </TableCell>
  );
}

