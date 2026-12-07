/**
 * Columnas de selección y folio de la tabla Cartera.
 * Extraídas de `carteraColumns.tsx` (Power of 10: archivos ≤ 200 líneas).
 * v13.490.0 — el área completa de la celda selecciona; el folio es el único
 * drilldown explícito y abre en pestaña nueva mientras haya selección.
 */
import { errorCobroPuePrevio } from "@/features/facturacion/domain/pueCobroPrevio";
import { Link } from "react-router";
import { Hint } from "@/components/shared/Hint";
import { Checkbox } from "@/components/ui/checkbox";
import { defineColumns } from "@/components/shared/DataTable";
import { COL_W } from "@/components/shared/dataTable/columnWidths";
import type { CarteraRow } from "./carteraColumns.types";

export function buildCarteraSelectionColumns() {
  return defineColumns<CarteraRow>([
    {
      id: "selection",
      header: ({ table }) => (
        <label
          className="flex h-9 w-full cursor-pointer items-center justify-center"
          data-no-row-nav
          onClick={(e) => e.stopPropagation()}
        >
          <Checkbox
            checked={
              table.getIsAllPageRowsSelected()
                ? true
                : table.getIsSomePageRowsSelected()
                  ? "indeterminate"
                  : false
            }
            onCheckedChange={(value) => table.toggleAllPageRowsSelected(!!value)}
            aria-label="Seleccionar todas"
          />
        </label>
      ),
      cell: ({ row }) => (
        <label
          className="flex h-9 w-full cursor-pointer items-center justify-center"
          data-no-row-nav
          onClick={(e) => e.stopPropagation()}
        >
          <Hint label={errorCobroPuePrevio(row.original)}>
            <span
              tabIndex={row.getCanSelect() ? undefined : 0}
              aria-label={errorCobroPuePrevio(row.original) ?? undefined}
              data-pue-review={!row.getCanSelect() || undefined}
            >
              <Checkbox
                disabled={!row.getCanSelect()}
                checked={row.getIsSelected()}
                onCheckedChange={(value) => row.toggleSelected(!!value)}
                aria-label={`Seleccionar factura ${row.original.numero ?? ""}`}
              />
            </span>
          </Hint>
        </label>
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
          <Link
            to={`/facturacion/${row.original.factura_id}`}
            data-no-row-nav
            target={haySeleccion ? "_blank" : undefined}
            rel={haySeleccion ? "noopener noreferrer" : undefined}
            title={haySeleccion ? "Se abre en pestaña nueva para no perder tu selección" : undefined}
            className="underline-offset-2 hover:underline focus-visible:underline"
            onClick={(e) => e.stopPropagation()}
          >
            {row.original.numero ?? "—"}
          </Link>
        );
      },
    },
  ]);
}
