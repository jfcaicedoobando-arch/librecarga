import { defineColumns, type ColumnDef } from "@/components/shared/DataTable";
import { columnasSaldos } from "@/components/shared/aging/columnasSaldos";
import type { CxcAgingRow } from "@/features/cxc/services/cxcAging";

export function buildCxcAgingColumns(moneda = "MXN"): ColumnDef<CxcAgingRow, unknown>[] {
  return defineColumns<CxcAgingRow>([
    {
      id: "cliente",
      header: "Cliente",
      accessorKey: "cliente_nombre",
      cell: ({ row }) => (
        <span className="font-medium">{row.original.cliente_nombre}</span>
      ),
      enableSorting: true,
    },
    ...columnasSaldos<CxcAgingRow>(moneda),
  ]);
}
