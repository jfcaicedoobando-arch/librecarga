import { defineColumns, type ColumnDef } from "@/components/shared/DataTable";
import { Checkbox } from "@/components/ui/checkbox";

/**
 * buildSelectionColumn — agrega una columna de checkbox (id `__select`) al
 * inicio de tus columnas. La selección se maneja con el estado nativo de
 * TanStack (`state.rowSelection`) — el caller usa `useRowSelection` y pasa
 * `rowSelection` + `onRowSelectionChange` al `<DataTable>`.
 *
 * Uso:
 *   const sel = useRowSelection();
 *   const cols = [buildSelectionColumn<Row>(), ...otras];
 *   <DataTable
 *     rowSelection={sel.rowSelection}
 *     onRowSelectionChange={sel.onRowSelectionChange}
 *     ...
 *   />
 */
/** Evita el doble toggle cuando el clic ya cayó sobre el propio checkbox. */
function esClickEnCheckbox(target: EventTarget | null): boolean {
  return target instanceof Element && !!target.closest('[role="checkbox"]');
}

export function buildSelectionColumn<T extends object>(): ColumnDef<T, unknown> {
  return defineColumns<T>([
    {
      id: "__select",
      header: ({ table }) => {
        const all = table.getIsAllPageRowsSelected();
        const some = table.getIsSomePageRowsSelected();
        return (
          <div
            data-no-row-nav
            onClick={(e) => {
              e.stopPropagation();
              if (esClickEnCheckbox(e.target)) return;
              table.toggleAllPageRowsSelected(!all);
            }}
            className="flex min-h-11 min-w-11 md:h-9 md:w-[40px] md:min-h-0 md:min-w-0 cursor-pointer items-center justify-center"
          >
            <Checkbox
              checked={all ? true : some ? "indeterminate" : false}
              onCheckedChange={(value) => table.toggleAllPageRowsSelected(!!value)}
              aria-label="Seleccionar todas las filas visibles"
            />
          </div>
        );
      },
      meta: { width: "w-[40px]", align: "center", className: "p-0" },
      cell: ({ row }) => (
        <div
          data-no-row-nav
          onClick={(e) => {
            e.stopPropagation();
            if (esClickEnCheckbox(e.target)) return;
            row.toggleSelected(!row.getIsSelected());
          }}
          className="flex min-h-11 min-w-11 md:h-9 md:w-[40px] md:min-h-0 md:min-w-0 cursor-pointer items-center justify-center"
        >
          <Checkbox
            checked={row.getIsSelected()}
            onCheckedChange={(value) => row.toggleSelected(!!value)}
            aria-label="Seleccionar fila"
          />
        </div>
      ),
      enableSorting: false,
    },
  ])[0];
}
