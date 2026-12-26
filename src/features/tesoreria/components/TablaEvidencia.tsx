import { DataTable, defineColumns } from "@/components/shared/DataTable";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { formatDate } from "@/lib/formatters";
import { useContenedorEstrecho } from "@/hooks/shared/useContenedorEstrecho";
import { useIsMobile } from "@/hooks/shared/useIsMobile";
import { clavePropuesta, etiquetaEstado, type propuestas } from "../domain/evidencia";
import { formatoImporteRevision } from "../domain/import/importesRevision";

type FilaEvidencia = ReturnType<typeof propuestas>[number];

export function TablaEvidencia({ filas, moneda, corte, marcados, marcar, setSeleccion, seleccion, detalleId }: {
  filas: FilaEvidencia[];
  moneda: string;
  corte?: string | null;
  marcados: string[];
  marcar: (lineas: string[]) => void;
  setSeleccion: (id: string) => void;
  seleccion?: string;
  detalleId: string;
}) {
  const { medir, estrecho } = useContenedorEstrecho(1060);
  const mobile = useIsMobile();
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
      className="min-h-11 md:min-h-9" aria-expanded={seleccion === fila.linea.id}
      aria-controls={seleccion === fila.linea.id ? detalleId : undefined}
      onClick={() => setSeleccion(fila.linea.id)}>
      Detalle
    </Button>
  );
  const estado = (fila: FilaEvidencia) => (
    <StatusBadge domain="conciliacion" status={etiquetaEstado(fila.estado)}
      label={/\.pdf$/i.test(fila.linea.archivo) && fila.estado === "Vinculada" ? "Vinculado al PDF" : etiquetaEstado(fila.estado)} />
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
    <ul className="max-h-96 divide-y overflow-y-auto rounded-md border text-body-sm" aria-label="Líneas del estado bancario">
      {filas.map((fila) => (
        <li key={fila.linea.id} className="space-y-2 px-3 py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="tabular-nums text-muted-foreground">{formatDate(fila.linea.fecha)}</p>
            {estado(fila)}
          </div>
          <p className="font-medium [overflow-wrap:anywhere]">{fila.linea.referencia} {fila.linea.concepto}</p>
          {fila.exacto && <p>Coincide con {fila.exacto.concepto}</p>}
          <div className="grid grid-cols-2 gap-2">
            <p>Importe <span className="block font-medium tabular-nums">{formatoImporteRevision(fila.linea.importe, moneda)}</span></p>
            <p>Pendiente <span className="block font-medium tabular-nums">{pendiente(fila)}</span></p>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            {verDetalle(fila)}
            {fila.exacto && <span className="inline-flex items-center gap-2">Incluir en lote {seleccionLote(fila)}</span>}
          </div>
        </li>
      ))}
    </ul>
    )
  ) : (
    <div className="max-h-72 overflow-auto">
      <DataTable
        data={filas}
        rowKey={(x) => x.linea.id}
        emptyMessage="Sin líneas en este periodo."
        columns={defineColumns<FilaEvidencia>([
          {
            id: "lote",
            header: "Lote",
            cell: ({ row }) => seleccionLote(row.original),
          },
          { id: "fecha", header: "Fecha", accessorFn: (x) => x.linea.fecha, cell: ({ row }) => formatDate(row.original.linea.fecha) },
          {
            id: "concepto",
            header: "Referencia y concepto",
            cell: ({
              row: {
                original: { linea: l, exacto },
              },
            }) => (
              <>
                {l.referencia} {l.concepto}
                {exacto && <p>Coincide con {exacto.concepto}</p>}
              </>
            ),
          },
          {
            id: "importe",
            header: "Importe",
            meta: { className: "tabular-nums" },
            accessorFn: (x) => formatoImporteRevision(x.linea.importe, moneda),
          },
          {
            id: "pendiente",
            header: "Pendiente",
            meta: { className: "tabular-nums" },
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
    </div>
  )}</div>;
}
