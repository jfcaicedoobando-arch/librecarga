import { defineColumns, type ColumnDef } from "@/components/shared/DataTable";
import { COL_W } from "@/components/shared/dataTable/columnWidths";
import { sortByString } from "@/components/shared/dataTable/sortingFns";
import { Badge } from "@/components/ui/badge";
import type { ProveedorListItem } from "@/features/proveedor/hooks";
import { toTitleCase } from "@/lib/formatters";
import { decodeHtmlEntities } from "@/lib/formatters/decodeHtmlEntities";
import { Hint } from "@/components/shared/Hint";

function OrigenBadge({ origen }: { origen: ProveedorListItem["origen_proveedor"] }) {
  if (!origen) return <span className="text-muted-foreground text-body-sm">—</span>;
  return (
    <Badge variant={origen === "Nacional" ? "info" : "warning"}>
      {origen}
    </Badge>
  );
}

export const proveedorColumns: ColumnDef<ProveedorListItem, unknown>[] = defineColumns<ProveedorListItem>([
  {
    id: "nombre",
    header: "Nombre",
    accessorFn: (p) => p.nombre,
    enableSorting: true,
    sortFn: sortByString<ProveedorListItem>((p) => p.nombre),
    meta: { width: COL_W.texto, className: "max-w-[280px] font-medium" },
    cell: ({ row }) => {
      const nombre = toTitleCase(row.original.nombre ?? "");
      const estadoAlta = (row.original as ProveedorListItem & { estado_alta?: string | null }).estado_alta;
      return (
        <div className="flex items-center gap-2 min-w-0">
          <Hint label={nombre}>
            <span className="block truncate leading-snug">
              {nombre}
            </span>
          </Hint>
          {estadoAlta === "provisional" && (
            <Badge variant="warning" size="sm" className="shrink-0">
              Provisional
            </Badge>
          )}
        </div>
      );
    },
  },
  {
    id: "tipo",
    header: "Tipo",
    meta: { width: COL_W.estado },
    cell: ({ row }) => row.original.tipo
      ? <Badge variant="secondary" className="font-normal">{row.original.tipo}</Badge>
      : <span className="text-body-sm text-muted-foreground">—</span>,
  },
  { id: "origen", header: "Origen", meta: { width: COL_W.short, className: "hidden xl:table-cell", headerClassName: "hidden xl:table-cell" }, cell: ({ row }) => <OrigenBadge origen={row.original.origen_proveedor} /> },
  {
    id: "rfc",
    header: "RFC / Tax ID",
    accessorFn: (p) => decodeHtmlEntities(p.rfc),
    enableSorting: true,
    sortFn: sortByString<ProveedorListItem>((p) => decodeHtmlEntities(p.rfc)),
    meta: { width: COL_W.folio, className: "text-body-sm font-mono hidden md:table-cell", headerClassName: "hidden md:table-cell" },
    cell: ({ row }) => {
      const rfc = decodeHtmlEntities(row.original.rfc);
      return rfc ? rfc : <span className="font-sans text-muted-foreground">Sin RFC</span>;
    },
  },
  {
    id: "contacto",
    header: "Contacto",
    meta: { width: COL_W.nombre, className: "text-body-sm hidden xl:table-cell", headerClassName: "hidden xl:table-cell" },
    cell: ({ row }) => row.original.contacto
      ? <Hint label={row.original.contacto}><span>{toTitleCase(row.original.contacto)}</span></Hint>
      : <span className="text-muted-foreground">—</span>,
  },
  {
    id: "moneda",
    header: "Moneda",
    meta: { width: COL_W.tiny, className: "text-body-sm hidden xl:table-cell", headerClassName: "hidden xl:table-cell" },
    cell: ({ row }) => row.original.moneda_preferida
      ? <Badge variant="outline" className="font-mono">{row.original.moneda_preferida}</Badge>
      : <span className="text-muted-foreground">—</span>,
  },
]);
