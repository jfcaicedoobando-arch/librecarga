import { conciliacion2027 } from "@/lib/conciliacion2027";
import { useRevisionMes } from "../hooks/useRevisionMes";
import { useState } from "react";
import { DataTable, defineColumns } from "@/components/shared/DataTable";
import { Button } from "@/components/ui/button";
import { todayLocalISO } from "@/lib/date/today";
import { propuestas, partida } from "../domain/evidencia";
import { formatoImporteRevision } from "../domain/import/importesRevision";
import { RevisarEvidencia } from "./RevisarEvidencia";

export function EvidenciaCuenta({ cuenta, permiso, recibido }: {
  cuenta: string;
  permiso: boolean;
  recibido?: { cuenta: string; mes: string; revision: number };
}) {
  if (!conciliacion2027 || !permiso) return null;
  return (
    <BandejaEvidencia
      key={cuenta + String(recibido?.revision)}
      cuenta={cuenta}
      periodo={recibido?.cuenta === cuenta ? recibido.mes : undefined}
    />
  );
}

export function BandejaEvidencia({ cuenta, periodo }: { cuenta: string; periodo?: string }) {
  const [mes, setMes] = useState(periodo ?? todayLocalISO().slice(0, 7));
  return (
    <section className="my-4 space-y-3 rounded-lg border p-4">
      <h2 className="text-base font-medium">Estado bancario original</h2>
      <p className="text-body-sm">
        Recibir un archivo conserva la evidencia sin modificar saldos. Cada vínculo requiere revisión.
      </p>
      <label>
        Periodo <input type="month" value={mes} onChange={(e) => setMes(e.target.value)} />
      </label>
      {mes && <RevisionMes key={cuenta + mes} cuenta={cuenta} mes={mes} />}
    </section>
  );
}

function RevisionMes({ cuenta, mes }: { cuenta: string; mes: string }) {
  const { q, seleccion, setSeleccion, filtro, setFiltro, marcados, marcar, descargar, accion } = useRevisionMes(
    cuenta,
    mes,
  );
  if (q.isError) return <p role="alert">No se pudo leer la cuenta. Comprueba los permisos y el periodo.</p>;
  if (!q.data) return <p role="status">Consultando evidencia…</p>;
  const { moneda } = q.data;
  const clave = (linea: string, apunte: { id: string; version: string }) =>
    JSON.stringify([linea, apunte.id, apunte.version]);
  const filas = propuestas(q.data),
    activa = filas.find((x) => x.linea.id === seleccion);
  const elegidas = filas.flatMap((x) =>
    x.exacto && marcados.includes(clave(x.linea.id, x.exacto))
      ? [partida(x.linea, x.exacto, x.pendiente / 100, "Referencia, fecha, cuenta e importe verificados")]
      : [],
  );
  const visible = filas.filter((r) => !filtro || r.estado === filtro);
  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <label>
          Estado{" "}
          <select
            value={filtro}
            onChange={(e) => {
              setFiltro(e.target.value);
              marcar([]);
            }}
          >
            <option value="">Todos</option>
            {["Pendiente", "Propuesta", "Aclaración", "Parcial", "Vinculada"].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
        <span>
          {visible.length} líneas · {q.data.moneda}
        </span>
        <Button
          variant="outline"
          size="sm"
          disabled={accion.isPending}
          onClick={() => marcar(visible.flatMap((x) => (x.exacto ? [clave(x.linea.id, x.exacto)] : [])))}
        >
          Seleccionar exactas
        </Button>
        <Button
          size="sm"
          disabled={
            !elegidas.length ||
            elegidas.length !== marcados.length ||
            q.isFetching ||
            accion.isPending ||
            elegidas.length > 500
          }
          onClick={() => accion.mutate({ tipo: "confirmar", datos: { partidas: elegidas } })}
        >
          Confirmar selección ({elegidas.length})
        </Button>
      </div>
      {elegidas.length !== marcados.length && (
        <p role="alert">Cambió una propuesta. Selecciona de nuevo las coincidencias.</p>
      )}
      {accion.isError && (
        <p role="alert">No se confirmó la operación. Actualiza y comprueba importes, periodo y permisos.</p>
      )}
      {accion.isSuccess && <p role="status">Revisión guardada.</p>}
      <div className="max-h-72 overflow-auto">
        <DataTable
          data={visible}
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
                    <input
                      type="checkbox"
                      aria-label={"Incluir " + l.referencia}
                      checked={marcados.includes(clave(l.id, exacto))}
                      onChange={(e) =>
                        marcar(
                          e.target.checked
                            ? [...marcados, clave(l.id, exacto)]
                            : marcados.filter((id) => id !== clave(l.id, exacto)),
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
            { id: "importe", header: "Importe", accessorFn: (x) => formatoImporteRevision(x.linea.importe, moneda) },
            {
              id: "pendiente",
              header: "Pendiente",
              accessorFn: (x) => formatoImporteRevision(x.pendiente / 100, moneda),
            },
            { id: "estado", header: "Estado", accessorFn: (x) => x.estado },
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
      {activa && (
        <Button
          variant="outline"
          size="sm"
          disabled={descargar.isPending}
          onClick={() => descargar.mutate(activa.linea)}
        >
          Descargar original · {activa.linea.archivo}
        </Button>
      )}
      {descargar.isError && <p role="alert">No se pudo descargar el original.</p>}
      {activa && (
        <RevisarEvidencia
          key={activa.linea.id}
          linea={activa.linea}
          datos={q.data}
          ocupado={accion.isPending}
          enviar={(tipo, datos) => accion.mutate({ tipo, datos })}
        />
      )}
    </>
  );
}
