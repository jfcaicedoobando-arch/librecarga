import { defineColumns, type ColumnDef } from "@/components/shared/DataTable";
import { columnasSaldos } from "@/components/shared/aging/columnasSaldos";
import type { CxpAgingRow } from "@/features/cxp/services/cxpAging";

export function buildCxpAgingColumns(): ColumnDef<CxpAgingRow, unknown>[] {
  return defineColumns<CxpAgingRow>([
    {
      id: "proveedor",
      header: "Proveedor",
      accessorKey: "proveedor_nombre",
      cell: ({ row }) => (
        <span className="font-medium">{row.original.proveedor_nombre}</span>
      ),
      enableSorting: true,
    },
    ...columnasSaldos<CxpAgingRow>(),
  ]);
}
