import { useState } from "react";
import { DataTable, defineColumns } from "@/components/shared/DataTable";
import PaginationControls from "@/components/shared/PaginationControls";
import SearchInput from "@/components/shared/SearchInput";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { formatDate } from "@/lib/formatters";
import { useContenedorEstrecho } from "@/hooks/shared/useContenedorEstrecho";
import { useIsMobile } from "@/hooks/shared/useIsMobile";
import { clavePropuesta, etiquetaEstado, type propuestas } from "../domain/evidencia";
import { formatoImporteRevision } from "../domain/import/importesRevision";

type FilaEvidencia = ReturnType<typeof propuestas>[number];
const PAGE_SIZE = 50;
const TODOS = "__todos__";
const ESTADOS = ["Pendiente", "Propuesta", "Aclaración", "Parcial", "Vinculada", "Histórica", "Revisar baja"];

export function FiltrosEvidencia({ id, estado, cambiarEstado, busqueda, buscar }: {
  id: string;
  estado: string;
  cambiarEstado: (valor: string) => void;
  busqueda: string;
  buscar: (valor: string) => void;
}) {
  return (
    <>
      <div className="w-full space-y-1 sm:w-48">
        <Label htmlFor={id}>Estado</Label>
        <Select value={estado || TODOS} onValueChange={(valor) => cambiarEstado(valor === TODOS ? "" : valor)}>
          <SelectTrigger id={id}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={TODOS}>Todos</SelectItem>
            {ESTADOS.map((x) => <SelectItem key={x} value={x}>{etiquetaEstado(x)}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <div className="w-full min-w-0 space-y-1 sm:w-80">
        <Label htmlFor={`${id}-buscar`}>Buscar en el estado bancario</Label>
        <SearchInput id={`${id}-buscar`} value={busqueda} onChange={buscar} placeholder="Referencia, concepto o importe" />
      </div>
    </>
  );
}

function nombreDetalle({ linea }: FilaEvidencia) {
  const dato = linea.referencia.trim() || linea.concepto;
  const repeticion = linea.ocurrencia > 1 ? ` · ocurrencia ${linea.ocurrencia}` : "";
  return `Detalle del ${formatDate(linea.fecha)} · ${dato}${repeticion}`;
}

export function TablaEvidencia({ filas, moneda, corte, marcados, marcar, setSeleccion, seleccion, detalleId, resetKey = "" }: {
  filas: FilaEvidencia[];
  moneda: string;
  corte?: string | null;
  marcados: string[];
  marcar: (lineas: string[]) => void;
  setSeleccion: (id: string) => void;
  seleccion?: string;
  detalleId: string;
  resetKey?: string;
}) {
  const { medir, estrecho } = useContenedorEstrecho(1060);
  const mobile = useIsMobile();
  const posicion = filas.findIndex(f => f.linea.id === seleccion);
  const destino = Math.max(0, Math.floor(posicion / PAGE_SIZE));
  const [paginaEstado, setPaginaEstado] = useState({ key: resetKey, page: destino, seleccion, posicion });
  if (paginaEstado.key !== resetKey || paginaEstado.seleccion !== seleccion || paginaEstado.posicion !== posicion) {
    const page = posicion < 0 && resetKey === paginaEstado.key ? paginaEstado.page : destino;
    setPaginaEstado({ key: resetKey, page, seleccion, posicion });
  }
  const totalPages = Math.max(1, Math.ceil(filas.length / PAGE_SIZE));
  const page = paginaEstado.key === resetKey ? Math.min(paginaEstado.page, totalPages - 1) : 0;
  const paginaActual = filas.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const pagination = {
    page, totalPages, pageSize: PAGE_SIZE, total: filas.length, hideWhenSinglePage: true,
    onPageChange: (next: number) => setPaginaEstado({ key: resetKey, page: next, seleccion, posicion }),
  };
  const seleccionLote = (fila: FilaEvidencia) => {
    const { linea, exacto } = fila;
    if (!exacto) return null;
    const clave = clavePropuesta(linea, exacto);
    return (
      <Checkbox
        aria-label={`Incluir ${linea.referencia}`}
        checked={marcados.includes(clave)}
        onCheckedChange={(checked) => marcar(checked === true
          ? [...marcados, clave]
          : marcados.filter((id) => id !== clave))}
      />
    );
  };
  const verDetalle = (fila: FilaEvidencia) => (
    <Button id={`${detalleId}-${fila.linea.id}`} size="sm" variant="outline"
      className="min-h-11 md:min-h-9" aria-label={nombreDetalle(fila)} aria-expanded={seleccion === fila.linea.id}
      aria-controls={seleccion === fila.linea.id ? detalleId : undefined}
      onClick={() => setSeleccion(fila.linea.id)}>
      Detalle
    </Button>
  );
  const estado = (fila: FilaEvidencia) => (
    <span className="inline-flex flex-wrap gap-1">
      <StatusBadge domain="conciliacion" status={etiquetaEstado(fila.estado)}
        className={fila.estado === "Aclaración" ? "border-warning/30 bg-warning/15" : undefined}
        label={/\.pdf$/i.test(fila.linea.archivo) && fila.estado === "Vinculada" ? "Vinculado al PDF" : etiquetaEstado(fila.estado)} />
      {fila.linea.revision?.aclaracion && fila.estado !== "Aclaración" &&
        <StatusBadge domain="conciliacion" status="Aclaración" label="En aclaración" className="border-warning/30 bg-warning/15" />}
    </span>
  );
  const incluidoEnApertura = (fila: FilaEvidencia) =>
    fila.estado === "Histórica" && !!corte && fila.linea.fecha < corte;
  const pendiente = (fila: FilaEvidencia) => incluidoEnApertura(fila)
    ? "Incluido en apertura"
    : formatoImporteRevision(fila.pendiente / 100, moneda);

  return <div ref={medir} className="min-w-0">{(mobile || estrecho) ? (
    filas.length === 0 ? (
      <EmptyStateInline message="Sin líneas en este periodo." />
    ) : (
    <>
    <ul className="divide-y text-body-sm" aria-label="Líneas del estado bancario">
      {paginaActual.map((fila) => (
        <li key={fila.linea.id} aria-current={seleccion === fila.linea.id ? "true" : undefined} className="space-y-2 py-3 aria-current:pl-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="tabular-nums text-muted-foreground">{formatDate(fila.linea.fecha)}</p>
            {estado(fila)}
          </div>
          <p className="font-medium [overflow-wrap:anywhere]">
            {fila.linea.referencia && <><span className="font-mono">{fila.linea.referencia}</span>{" "}</>}{fila.linea.concepto}
          </p>
          {fila.exacto && <p>Coincide con {fila.exacto.concepto}</p>}
          <div className="flex flex-wrap justify-between gap-2">
            <p>Importe <span className="block font-medium tabular-nums">{formatoImporteRevision(fila.linea.importe, moneda)}</span></p>
            <p>Pendiente <span className="block font-medium tabular-nums">{pendiente(fila)}</span></p>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            {verDetalle(fila)}
            {fila.exacto && <label className="inline-flex min-h-11 max-w-full cursor-pointer items-center gap-2 pr-2 whitespace-normal">Incluir en lote {seleccionLote(fila)}</label>}
          </div>
        </li>
      ))}
    </ul>
    <PaginationControls {...pagination} />
    </>
    )
  ) : (
      <DataTable
        data={paginaActual}
        tableClassName="w-full"
        scrollClassName="max-h-96 overscroll-contain"
        stickyHeader
        pagination={pagination}
        rowKey={(x) => x.linea.id}
        emptyMessage="Sin líneas en este periodo."
        columns={defineColumns<FilaEvidencia>([
          {
            id: "lote",
            header: "Lote",
            cell: ({ row }) => seleccionLote(row.original),
          },
          { id: "fecha", header: "Fecha", accessorFn: (x) => x.linea.fecha, cell: ({ getValue }) => <span className="tabular-nums">{formatDate(getValue<string>())}</span> },
          {
            id: "concepto",
            header: "Referencia y concepto",
            cell: ({
              row: {
                original: { linea: l, exacto },
              },
            }) => (
              <div className="whitespace-normal [overflow-wrap:anywhere]">
                {l.referencia && <span className="block font-mono text-body-sm text-muted-foreground">{l.referencia}</span>}
                {l.concepto}
                {exacto && <p className="text-body-sm text-muted-foreground">Coincide con {exacto.concepto}</p>}
              </div>
            ),
          },
          {
            id: "importe",
            header: "Importe",
            meta: { align: "right", className: "whitespace-nowrap tabular-nums" },
            accessorFn: (x) => formatoImporteRevision(x.linea.importe, moneda),
          },
          {
            id: "pendiente",
            header: "Pendiente",
            meta: { align: "right", className: "whitespace-nowrap tabular-nums" },
            accessorFn: pendiente,
          },
          { id: "estado", header: "Estado", accessorFn: (x) => etiquetaEstado(x.estado), cell: ({ row }) => estado(row.original) },
          {
            id: "revisar",
            header: "Revisar",
            cell: ({ row }) => verDetalle(row.original),
          },
        ])}
      />
  )}</div>;
}
