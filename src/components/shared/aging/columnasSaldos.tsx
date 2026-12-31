import { defineColumns, type ColumnDef } from "@/components/shared/DataTable";
import { CUBETAS_AGING, CUBETA_LABELS_LARGAS } from "@/lib/aging/buckets";
import type { FilaAging } from "@/lib/aging/saldos";
import { formatCurrency } from "@/lib/formatters";
import { cn } from "@/lib/utils";

/** CxC formatea en la moneda activa y CxP en la moneda de cada fila. */
export function columnasSaldos<T extends FilaAging>(moneda?: string): ColumnDef<T, unknown>[] {
  return defineColumns<T>([
    {
      id: "facturas",
      header: "Facturas",
      accessorKey: "num_facturas",
      cell: ({ row }) => <span className="tabular-nums">{row.original.num_facturas}</span>,
      enableSorting: true,
      meta: { align: "right" },
    },
    ...CUBETAS_AGING.map((key): ColumnDef<T, unknown> => ({
      id: key,
      header: CUBETA_LABELS_LARGAS[key],
      accessorKey: key,
      cell: ({ row: { original } }) => {
        const value = original[key];
        if (!value) return <span className="text-muted-foreground">—</span>;
        const vencido = key !== "vigente" && value > 0;
        return (
          <span className={cn("tabular-nums", vencido && "text-destructive font-medium")}>
            {formatCurrency(value, moneda ?? original.moneda)}
          </span>
        );
      },
      enableSorting: true,
      meta: { align: "right" },
    })),
    {
      id: "saldo",
      header: "Total",
      accessorKey: "saldo_total",
      cell: ({ row }) => (
        <span className="tabular-nums font-semibold">
          {formatCurrency(row.original.saldo_total, moneda ?? row.original.moneda)}
        </span>
      ),
      enableSorting: true,
      meta: { align: "right" },
    },
  ]);
}
