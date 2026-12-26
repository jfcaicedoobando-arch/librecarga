/**
 * Tabla de rutas marítimas (cuerpo de CosteoRutas).
 * v13.172.17: migrado a `DataTable` (Fase 4 homologación); preserva
 * onRowClick para navegar a `/costeo/tarifas` y estado derivado con `computeRutaEstado`.
 */
import { useMemo } from "react";
import { Link, useNavigate } from "react-router";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Tooltip, TooltipContent, TooltipTrigger,
} from "@/components/ui/tooltip";
import { AlertTriangle, ExternalLink, Trash2 } from "lucide-react";
import { defineColumns, type ColumnDef } from "@/components/shared/DataTable";
import { ResponsiveDataTable } from "@/components/shared/dataTable/ResponsiveDataTable";
import { statusColumn } from "@/components/shared/dataTable/columnBuilders";
import { sortByString, sortByNumber, sortByDate } from "@/components/shared/dataTable/sortingFns";
import { formatFechaDia } from "@/lib/formatters/dates";
import {
  computeRutaEstado, diasParaExpirar, DIAS_POR_VENCER, type RutaEstadoMeta,
} from "@/features/costeo/utils/rutaEstado";
import { destinoDe, etiquetaPuertoCompleta, origenDe } from "@/features/costeo/utils/puertoLabel";
import { CosteoRutasMobileCard } from "./CosteoRutasMobileCard";
import { PuertoCelda } from "./PuertoCelda";
import { useLocalPagination } from "@/hooks/shared/useLocalPagination";

export interface RutaRow {
  id: string;
  puerto_origen_nombre?: string | null;
  puerto_origen_code?: string | null;
  puerto_origen_country?: string | null;
  puerto_destino_nombre?: string | null;
  puerto_destino_code?: string | null;
  puerto_destino_country?: string | null;
  tarifas_vigentes_count?: number | null;
  proveedores_count?: number | null;
  proxima_expiracion?: string | null;
  ultima_actualizacion_tarifa?: string | null;
}

export interface FilaRuta {
  ruta: RutaRow;
  meta: RutaEstadoMeta;
}

interface Props {
  rutasOrdenadas: FilaRuta[];
  isLoading: boolean;
  totalRutas: number;
  onEliminar: (id: string) => void;
}

export function CosteoRutasTable({ rutasOrdenadas, isLoading, totalRutas, onEliminar }: Props) {
  const navigate = useNavigate();
  const { pageRows, pagination } = useLocalPagination(rutasOrdenadas, 50);

  const columns = useMemo<ColumnDef<FilaRuta, unknown>[]>(
    () => defineColumns<FilaRuta>([
      {
        id: "origen",
        header: "Origen",
        accessorFn: (f) => etiquetaPuertoCompleta(origenDe(f.ruta)),
        sortFn: sortByString((f) => etiquetaPuertoCompleta(origenDe(f.ruta))),
        enableSorting: true,
        meta: { sticky: true },
        cell: ({ row }) => <PuertoCelda puerto={origenDe(row.original.ruta)} />,
      },
      {
        id: "destino",
        header: "Destino",
        accessorFn: (f) => etiquetaPuertoCompleta(destinoDe(f.ruta)),
        sortFn: sortByString((f) => etiquetaPuertoCompleta(destinoDe(f.ruta))),
        enableSorting: true,
        cell: ({ row }) => <PuertoCelda puerto={destinoDe(row.original.ruta)} />,
      },
      {
        id: "tarifas",
        header: "Tarifas vigentes",
        accessorFn: (f) => f.ruta.tarifas_vigentes_count ?? 0,
        sortFn: sortByNumber((f) => f.ruta.tarifas_vigentes_count ?? 0),
        enableSorting: true,
        meta: { align: "center" },
        cell: ({ row }) => {
          const count = row.original.ruta.tarifas_vigentes_count ?? 0;
          if (count === 0) return <Badge variant="destructive">Sin tarifa</Badge>;
          return <Badge variant={count >= 3 ? "default" : "outline"}>{count}</Badge>;
        },
      },
      {
        id: "proveedores",
        header: "Proveedores",
        accessorFn: (f) => f.ruta.proveedores_count ?? 0,
        sortFn: sortByNumber((f) => f.ruta.proveedores_count ?? 0),
        enableSorting: true,
        meta: { align: "center", className: "text-body text-muted-foreground tabular-nums" },
        cell: ({ row }) => row.original.ruta.proveedores_count ?? 0,
      },
      {
        id: "proxima",
        header: "Próxima a vencer",
        accessorFn: (f) => f.ruta.proxima_expiracion,
        sortFn: sortByDate((f) => f.ruta.proxima_expiracion),
        enableSorting: true,
        meta: { className: "text-body" },
        cell: ({ row }) => {
          const ruta = row.original.ruta;
          if (!ruta.proxima_expiracion) return <span className="text-muted-foreground">—</span>;
          const dias = diasParaExpirar(ruta as Parameters<typeof computeRutaEstado>[0]);
          const porVencer = dias !== null && dias <= DIAS_POR_VENCER;
          return (
            <span className={porVencer ? "text-destructive font-medium" : "text-muted-foreground"}>
              {porVencer && <AlertTriangle className="inline size-3.5 mr-1" />}
              {formatFechaDia(ruta.proxima_expiracion)}
            </span>
          );
        },
      },
      {
        id: "actualizacion",
        header: "Última actualización",
        accessorFn: (f) => f.ruta.ultima_actualizacion_tarifa,
        sortFn: sortByDate((f) => f.ruta.ultima_actualizacion_tarifa),
        enableSorting: true,
        meta: { className: "text-body text-muted-foreground" },
        cell: ({ row }) => formatFechaDia(row.original.ruta.ultima_actualizacion_tarifa),
      },
      statusColumn<FilaRuta>({
        id: "estado",
        header: "Estado",
        domain: "ruta_maritima",
        accessor: (f) => f.meta.label,
      }),
      {
        id: "acciones",
        header: "Acciones",
        meta: { width: "w-32", align: "right" },
        cell: ({ row }) => (
          <div className="flex gap-1 justify-end" onClick={(e) => e.stopPropagation()}>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button asChild size="icon" variant="ghost">
                  <Link
                    to={`/costeo/tarifas?ruta=${row.original.ruta.id}`}
                    aria-label="Ver tarifas de esta ruta"
                  >
                    <ExternalLink className="size-4" />
                  </Link>
                </Button>
              </TooltipTrigger>
              <TooltipContent>Ver tarifas</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  size="icon"
                  variant="ghost"
                  onClick={() => onEliminar(row.original.ruta.id)}
                  aria-label="Eliminar ruta"
                >
                  <Trash2 className="size-4 text-destructive" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Eliminar ruta</TooltipContent>
            </Tooltip>
          </div>
        ),
      },
    ]),
    [onEliminar],
  );

  return (
    <Card>
      <ResponsiveDataTable<FilaRuta>
        columns={columns}
        data={pageRows}
        pagination={pagination}
        rowKey={(f) => f.ruta.id}
        isLoading={isLoading}
        getRowHref={(f) => `/costeo/tarifas?ruta=${f.ruta.id}`}
        emptyMessage={totalRutas === 0 ? "Sin rutas registradas." : "Sin rutas para el filtro seleccionado."}
        mobileCard={(fila) => (
          <CosteoRutasMobileCard
            fila={fila}
            onVer={() => navigate(`/costeo/tarifas?ruta=${fila.ruta.id}`)}
            onEliminar={() => onEliminar(fila.ruta.id)}
          />
        )}
      />
    </Card>
  );
}
