/**
 * Columnas de selección y folio de la tabla Cartera.
 * Extraídas de `carteraColumns.tsx` (Power of 10: archivos ≤ 200 líneas).
 * v13.490.0 — el área completa de la celda selecciona; el folio es el único
 * drilldown explícito y abre en pestaña nueva mientras haya selección.
 */
import { motivoBloqueoCobro } from "./carteraLote";
import { Link } from "react-router";
import { Hint } from "@/components/shared/Hint";
import { defineColumns } from "@/components/shared/DataTable";
import { COL_W } from "@/components/shared/dataTable/columnWidths";
import type { CarteraRow } from "./carteraColumns.types";
import {
  CarteraSelectAllCheckbox,
  CarteraSelectRowCheckbox,
} from "./carteraColumns.selectionCells";

export function buildCarteraSelectionColumns() {
  return defineColumns<CarteraRow>([
    {
      id: "selection",
      header: ({ table }) => (
        <CarteraSelectAllCheckbox
          checked={
            table.getIsAllPageRowsSelected()
              ? true
              : table.getIsSomePageRowsSelected()
                ? "indeterminate"
                : false
          }
          onCheckedChange={(value) => table.toggleAllPageRowsSelected(value)}
        />
      ),
      cell: ({ row }) => (
        <CarteraSelectRowCheckbox
          canSelect={row.getCanSelect()}
          checked={row.getIsSelected()}
          motivo={motivoBloqueoCobro(row.original)}
          numero={row.original.numero}
          onToggle={(value) => row.toggleSelected(value)}
        />
      ),
      enableSorting: false,
      enableHiding: false,
      meta: { width: COL_W.micro, className: "p-0" },
    },
    {
      id: "numero",
      header: "Folio",
      accessorFn: (r) => r.numero ?? "",
      enableSorting: true,
      meta: { width: COL_W.monto, className: "font-medium whitespace-nowrap", sticky: true },
      cell: ({ row, table }) => {
        const haySeleccion = table.getSelectedRowModel().rows.length > 0;
        return (
          <Hint label={haySeleccion ? "Se abre en pestaña nueva para no perder tu selección" : undefined}>
            <Link
              to={`/facturacion/${row.original.factura_id}`}
              data-no-row-nav
              target={haySeleccion ? "_blank" : undefined}
              rel={haySeleccion ? "noopener noreferrer" : undefined}
              className="underline-offset-2 hover:underline focus-visible:underline"
              onClick={(e) => e.stopPropagation()}
            >
              {row.original.numero ?? "—"}
            </Link>
          </Hint>
        );
      },
    },
  ]);
}
