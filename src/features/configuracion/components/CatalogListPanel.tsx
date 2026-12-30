import { useState } from "react";
import { Pencil, Trash2 } from "lucide-react";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { CatalogQueryError } from "@/components/shared/CatalogQueryError";
import { DataTable, defineColumns, type ColumnDef } from "@/components/shared/DataTable";
import { TABLE_DENSITY } from "@/components/shared/dataTable/tableTokens";
import SearchInput from "@/components/shared/SearchInput";
import { Button } from "@/components/ui/button";
import { usePermissions } from "@/hooks/shared";
import { normalizarBusqueda } from "@/lib/text/normalizarBusqueda";
import { SwitchVisibilidadOrg } from "./SwitchVisibilidadOrg";

const plurales = { naviera: "navieras", puerto: "puertos", tipo: "tipos de contenedor" };

interface Fila {
  id: string;
  code: string;
  name: string;
  country?: string;
  activo: boolean;
  activoOrg?: boolean;
}

interface Props<T extends Fila> {
  entidad: keyof typeof plurales;
  onVisibilidad: (cambio: { id: string; activo: boolean }) => void;
  onEditar?: (item: T) => void;
  onEliminar: (item: T) => void;
  eliminando: boolean;
  query: {
    data?: T[];
    isLoading: boolean;
    isError: boolean;
    error: unknown;
    isFetching: boolean;
    refetch: () => Promise<unknown>;
  };
}

const visibleOrg = (fila: Fila) => fila.activoOrg ?? fila.activo;

function columnas<T extends Fila>({ entidad, onVisibilidad, onEliminar, onEditar, eliminando }: Props<T>, isSuperAdmin: boolean) {
  const nombre = entidad === "tipo" ? "tipo de contenedor" : entidad;
  const comunes: ColumnDef<T, unknown>[] = [
    { id: "code", header: "Código", meta: { className: "font-mono text-label" }, cell: ({ row }) => row.original.code },
    { id: "name", header: "Nombre", cell: ({ row }) => row.original.name },
  ];
  if (entidad === "puerto") comunes.push({ id: "country", header: "País", cell: ({ row }) => row.original.country });

  return defineColumns<T>([
    ...comunes,
    {
      id: "activo", header: "Visible en mi empresa",
      meta: { className: "text-center", headerClassName: "text-center" },
      cell: ({ row: { original: item } }) => (
        <SwitchVisibilidadOrg
          visible={visibleOrg(item)}
          activoGlobal={item.activo}
          onChange={(activo) => onVisibilidad({ id: item.id, activo })}
          ariaLabel={`${visibleOrg(item) ? "Ocultar" : "Mostrar"} ${nombre} ${item.name} en mi empresa`}
        />
      ),
    },
    {
      id: onEditar ? "acciones" : "eliminar", header: "",
      meta: { headerClassName: onEditar ? "w-24" : "w-12" },
      cell: ({ row: { original: item } }) => {
        // La empresa sólo cambia su visibilidad. La plataforma administra el catálogo global.
        if (!isSuperAdmin) return null;
        const eliminar = (
          <Button variant="ghost" size="icon" className="min-h-11 min-w-11 md:h-8 md:w-8 md:min-h-0 md:min-w-0 text-destructive hover:text-destructive"
            disabled={eliminando} onClick={() => onEliminar(item)} aria-label={`Eliminar ${entidad} ${item.name}`}>
            <Trash2 className="h-4 w-4" />
          </Button>
        );
        if (!onEditar) return eliminar;
        return (
          <div className="flex justify-end gap-1">
            <Button variant="ghost" size="icon" className="min-h-11 min-w-11 md:h-8 md:w-8 md:min-h-0 md:min-w-0"
              onClick={() => onEditar(item)} aria-label={`Editar ${entidad} ${item.name}`}>
              <Pencil className="h-4 w-4" />
            </Button>
            {eliminar}
          </div>
        );
      },
    },
  ]);
}

export function CatalogListPanel<T extends Fila>(props: Props<T>) {
  const { entidad, query } = props;
  const { data: items = [], isLoading, isError, error, isFetching, refetch } = query;
  const { isSuperAdmin } = usePermissions();
  const [busqueda, setBusqueda] = useState("");
  const termino = normalizarBusqueda(busqueda);
  const nombrePlural = plurales[entidad];
  const porPais = entidad === "puerto";
  const placeholder = porPais ? "Buscar por código, nombre o país…" : "Buscar por código o nombre…";
  const filtered = termino
    ? items.filter(({ code, name, country }) => (porPais ? [code, name, country ?? ""] : [code, name])
      .some((valor) => normalizarBusqueda(valor).includes(termino)))
    : items;

  return (
    <>
      <SearchInput value={busqueda} onChange={setBusqueda} placeholder={placeholder} />
      <div className="max-h-[calc(100dvh-20rem)] min-h-[320px] overflow-auto rounded-md border">
        <DataTable
          columns={columnas(props, isSuperAdmin)}
          data={filtered}
          isLoading={isLoading}
          isError={isError}
          errorState={<CatalogQueryError error={error} onRetry={() => void refetch()} retrying={isFetching} />}
          emptyMessage={`No se encontraron ${nombrePlural}`}
          emptyState={items.length > 0 && termino ? (
            <EmptyStateInline message="Sin coincidencias"
              action={{ label: "Limpiar búsqueda", onClick: () => setBusqueda("") }} />
          ) : undefined}
          rowKey={(item) => item.id}
          rowClassName={(item) => visibleOrg(item) ? "" : "opacity-50"}
          density={TABLE_DENSITY.embebida}
        />
      </div>
      {!isLoading && !isError && (
        <div className="text-label text-muted-foreground">
          {termino && <p role="status">{filtered.length} de {items.length} {nombrePlural} coinciden con la búsqueda.</p>}
          <p>Catálogo completo · {items.length} {nombrePlural} en total · {items.filter(visibleOrg).length} visibles en mi empresa</p>
        </div>
      )}
    </>
  );
}
