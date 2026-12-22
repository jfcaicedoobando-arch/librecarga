import { conciliacion2027 } from "@/lib/conciliacion2027";
import { tesoreria } from "../queryKeys";
import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { todayLocalISO } from "@/lib/date/today";
import { propuestas, partida } from "../domain/evidencia";
import { descargarOriginal, guardar, revisar } from "../services/evidencia";
import { RevisarEvidencia } from "./RevisarEvidencia";

export function EvidenciaCuenta({
  cuenta,
  permiso,
  recibido,
}: {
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
      <h2 className="font-semibold">Estado bancario original</h2>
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
  const q = useQuery({
    queryKey: tesoreria.evidencias(cuenta, mes),
    queryFn: () => revisar(cuenta, mes),
    retry: false,
  });
  const [seleccion, setSeleccion] = useState("");
  const [filtro, setFiltro] = useState("");
  const [marcados, marcar] = useState<string[]>([]);
  const descargar = useMutation({
    mutationFn: ({ id, archivo }: { id: string; archivo: string }) => descargarOriginal(cuenta, id, archivo),
  });
  const accion = useMutation({
    mutationFn: ({ tipo, datos }: { tipo: "confirmar" | "clasificar" | "revertir"; datos: object }) =>
      guardar(cuenta, tipo, datos),
    onSettled: async () => {
      marcar([]);
      setSeleccion("");
      await q.refetch();
    },
  });
  if (q.isError) return <p role="alert">No se pudo leer la cuenta. Comprueba los permisos y el periodo.</p>;
  if (!q.data) return <p role="status">Consultando evidencia…</p>;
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
        <table className="w-full text-left text-body-sm">
          <thead>
            <tr>
              {["Lote", "Fecha", "Referencia y concepto", "Importe", "Pendiente", "Estado", "Revisar"].map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visible.map(({ linea: l, exacto, pendiente, estado }) => (
              <tr key={l.id} className="border-b">
                <td>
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
                </td>
                <td>{l.fecha}</td>
                <td>
                  {l.referencia} {l.concepto}
                  {exacto && <p>Coincide con {exacto.concepto}</p>}
                </td>
                <td>{l.importe.toFixed(2)}</td>
                <td>{(pendiente / 100).toFixed(2)}</td>
                <td>{estado}</td>
                <td>
                  <Button size="sm" variant="outline" onClick={() => setSeleccion(l.id)}>
                    Detalle
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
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
