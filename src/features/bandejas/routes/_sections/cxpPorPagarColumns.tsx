/**
 * Columnas de la tabla /compras/por-pagar.
 * Sin <Link> inline: navegación por row-click desde el consumer.
 */
import { defineColumns, type ColumnDef } from "@/components/shared/DataTable";
import { moneyColumn } from "@/components/shared/dataTable/columnBuilders";
import { COL_W } from "@/components/shared/dataTable/columnWidths";
import { Hint } from "@/components/shared/Hint";
import { formatDate, toTitleCase } from "@/lib/formatters";
import { formatCurrency } from "@/lib/formatters/numbers";
import { ToneBadge } from "@/components/shared/ToneBadge";
import type { ChipTone } from "@/lib/ui/badgeTone";
import type { useCxpPorPagar } from "@/features/bandejas/hooks/useBandejas";
import { Checkbox } from "@/components/ui/checkbox";

export type CxpRow = NonNullable<ReturnType<typeof useCxpPorPagar>["data"]>[number];

function toneDiasParaVencer(dias: number): ChipTone {
  if (dias < 0) return "destructive";
  if (dias <= 7) return "warning";
  return "neutral";
}

function etiquetaDias(dias: number): string {
  if (dias < 0) return `${Math.abs(dias)} venc.`;
  if (dias === 0) return "Hoy";
  return `${dias}d`;
}

export function buildCxpPorPagarColumns(): ColumnDef<CxpRow, unknown>[] {
  return defineColumns<CxpRow>([
    {
      id: "selection",
      header: ({ table }) => (
        <Checkbox
          checked={
            table.getIsAllPageRowsSelected()
              ? true
              : table.getIsSomePageRowsSelected()
                ? "indeterminate"
                : false
          }
          onCheckedChange={(value) => table.toggleAllPageRowsSelected(!!value)}
          aria-label="Seleccionar todos"
        />
      ),
      cell: ({ row }) => (
        <Checkbox
          checked={row.getIsSelected()}
          onCheckedChange={(value) => row.toggleSelected(!!value)}
          aria-label="Seleccionar fila"
        />
      ),
      enableSorting: false,
      enableHiding: false,
      meta: { width: COL_W.micro },
    },
    {
      id: "proveedor",
      header: "Proveedor",
      accessorFn: (r) => r.proveedor_nombre ?? "",
      enableSorting: true,
      meta: { width: COL_W.texto, className: "font-medium max-w-[240px] truncate", sticky: true },
      cell: ({ row }) => toTitleCase(row.original.proveedor_nombre ?? "") || "—",
    },
    {
      id: "folio",
      header: () => <span className="whitespace-normal">Folio proveedor</span>,
      accessorFn: (r) => r.folio_proveedor ?? "",
      enableSorting: true,
      meta: { width: COL_W.folio, className: "font-mono text-label whitespace-nowrap" },
      cell: ({ row }) => row.original.folio_proveedor ?? "—",
    },
    {
      id: "embarque",
      header: "Embarque",
      enableSorting: false,
      meta: { width: COL_W.folio, className: "font-mono text-label hidden 2xl:table-cell", headerClassName: "hidden 2xl:table-cell" },
      cell: ({ row }) => row.original.expediente ?? "—",
    },
    {
      id: "vencimiento",
      header: "Vencimiento",
      accessorFn: (r) => r.fecha_vencimiento ?? "",
      enableSorting: true,
      meta: { width: COL_W.fecha, className: "text-label whitespace-nowrap" },
      cell: ({ row }) => (
        <span className="inline-flex items-center gap-1.5">
          {row.original.fecha_vencimiento ? formatDate(row.original.fecha_vencimiento) : "—"}
          {row.original.fecha_programada_pago && (
            <Hint label={`Pago programado: ${formatDate(row.original.fecha_programada_pago)}`}>
              <span>
                <ToneBadge tone="info" size="sm">Prog.</ToneBadge>
              </span>
            </Hint>
          )}
        </span>
      ),
    },
    {
      id: "dias",
      header: "Días",
      accessorFn: (r) => r.dias_para_vencer ?? 0,
      enableSorting: true,
      meta: { width: COL_W.estado, align: "center" },
      cell: ({ row }) => {
        const dias = row.original.dias_para_vencer ?? 0;
        return (
          <ToneBadge tone={toneDiasParaVencer(dias)} size="md">
            {etiquetaDias(dias)}
          </ToneBadge>
        );
      },
    },
    {
      ...moneyColumn<CxpRow>({
        id: "total",
        header: "Total",
        accessor: (r) => Number(r.total),
        currencyAccessor: (r) => r.moneda,
      }),
      meta: { width: COL_W.monto, align: "right", className: "tabular-nums whitespace-nowrap hidden 2xl:table-cell", headerClassName: "hidden 2xl:table-cell" },
    },
    {
      ...moneyColumn<CxpRow>({
        id: "pagado",
        header: "Pagado",
        accessor: (r) => Number(r.pagado),
        currencyAccessor: (r) => r.moneda,
      }),
      meta: { width: COL_W.monto, align: "right", className: "tabular-nums whitespace-nowrap text-success hidden 2xl:table-cell", headerClassName: "hidden 2xl:table-cell" },
    },
    {
      ...moneyColumn<CxpRow>({
        id: "saldo",
        header: "Saldo",
        accessor: (r) => Number(r.saldo),
        currencyAccessor: (r) => r.moneda,
      }),
      meta: { width: COL_W.monto, align: "right", className: "tabular-nums whitespace-nowrap font-semibold" },
      cell: ({ row }) => {
        const pagado = Number(row.original.pagado ?? 0);
        return (
          <div className="text-right tabular-nums whitespace-nowrap">
            <span className="font-semibold">{formatCurrency(Number(row.original.saldo), row.original.moneda)}</span>
            {pagado > 0 && (
              <span className="block text-label font-normal text-muted-foreground 2xl:hidden">
                Pagado: {formatCurrency(pagado, row.original.moneda)}
              </span>
            )}
          </div>
        );
      },
    },
  ]);
}
