import { DataTable, defineColumns } from "@/components/shared/DataTable";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { clavePropuesta, etiquetaEstado, type propuestas } from "../domain/evidencia";
import { formatoImporteRevision } from "../domain/import/importesRevision";

export function TablaEvidencia({ filas, moneda, marcados, marcar, setSeleccion }: {
  filas: ReturnType<typeof propuestas>;
  moneda: string;
  marcados: string[];
  marcar: (lineas: string[]) => void;
  setSeleccion: (id: string) => void;
}) {
  return (
    <div className="max-h-72 overflow-auto">
      <DataTable
        data={filas}
        rowKey={(x) => x.linea.id}
        emptyMessage="Sin líneas en este periodo."
        columns={defineColumns<(typeof filas)[number]>([
          {
            id: "lote",
            header: "Lote",
            cell: ({
              row: {
                original: { linea: l, exacto },
              },
            }) => (
              <>
                {exacto && (
                  <Checkbox
                    aria-label={"Incluir " + l.referencia}
                    checked={marcados.includes(clavePropuesta(l, exacto))}
                    onCheckedChange={(checked) =>
                      marcar(
                        checked === true
                          ? [...marcados, clavePropuesta(l, exacto)]
                          : marcados.filter((id) => id !== clavePropuesta(l, exacto)),
                      )
                    }
                  />
                )}
              </>
            ),
          },
          { id: "fecha", header: "Fecha", accessorFn: (x) => x.linea.fecha },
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
            accessorFn: (x) => formatoImporteRevision(x.pendiente / 100, moneda),
          },
          { id: "estado", header: "Estado", accessorFn: (x) => etiquetaEstado(x.estado) },
          {
            id: "revisar",
            header: "Revisar",
            cell: ({ row }) => (
              <Button size="sm" variant="outline" onClick={() => setSeleccion(row.original.linea.id)}>
                Detalle
              </Button>
            ),
          },
        ])}
      />
    </div>
  );
}
