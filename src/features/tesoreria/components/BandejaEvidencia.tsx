import { useRevisionMes } from "../hooks/useRevisionMes";
import { useState } from "react";
import { TablaEvidencia } from "./TablaEvidencia";
import { Button } from "@/components/ui/button";
import { todayLocalISO } from "@/lib/date/today";
import { propuestas, partida, clavePropuesta } from "../domain/evidencia";
import { RevisarEvidencia } from "./RevisarEvidencia";
import type { CuentaPdf } from "../domain/estadoPdf";
import { PanelEstadoPdf } from "./PanelEstadoPdf";
import { AperturaBancaria } from "./ControlBanco";

export function EvidenciaCuenta({
  cuenta,
  permiso,
  recibido,
  datosCuenta,
}: {
  datosCuenta?: CuentaPdf;
  cuenta: string;
  permiso: boolean;
  recibido?: { cuenta: string; mes: string; revision: number };
}) {
  if (!permiso) return null;
  return (
    <BandejaEvidencia
      key={cuenta + String(recibido?.revision)}
      cuenta={cuenta}
      datosCuenta={datosCuenta}
      periodo={recibido?.cuenta === cuenta ? recibido.mes : undefined}
    />
  );
}

export function BandejaEvidencia({
  cuenta,
  periodo,
  datosCuenta,
}: {
  cuenta: string;
  periodo?: string;
  datosCuenta?: CuentaPdf;
}) {
  const [mes, setMes] = useState(() => {
    const parametro = new URLSearchParams(globalThis.location?.search).get("mes");
    return (
      periodo ?? (parametro && /^\d{4}-(0[1-9]|1[0-2])$/.test(parametro) ? parametro : todayLocalISO().slice(0, 7))
    );
  });
  return (
    <section className="my-4 space-y-3 rounded-lg border p-4">
      <h2 className="text-base font-medium">Estado bancario original</h2>
      <p className="text-body-sm">
        Recibir un archivo conserva la evidencia sin modificar saldos. Cada vínculo requiere revisión.
      </p>
      <label>
        Periodo <input type="month" value={mes} onChange={(e) => setMes(e.target.value)} />
      </label>
      {mes && datosCuenta?.id === cuenta && (
        <PanelEstadoPdf key={datosCuenta.organization_id + cuenta + mes} cuenta={datosCuenta} mes={mes} />
      )}
      {mes && <RevisionMes key={cuenta + mes} cuenta={cuenta} mes={mes} />}
    </section>
  );
}

function RevisionMes({ cuenta, mes }: { cuenta: string; mes: string }) {
  const {
    q,
    error,
    errorConsulta,
    seleccion,
    setSeleccion,
    filtro,
    setFiltro,
    marcados,
    marcar,
    descargar,
    accion,
  } = useRevisionMes(cuenta, mes);
  if (q.isError) return <p role="alert">No se pudo leer la cuenta. {errorConsulta}</p>;
  if (!q.data) return <p role="status">Consultando evidencia…</p>;
  const { moneda } = q.data;
  const filas = propuestas(q.data),
    activa = filas.find((x) => x.linea.id === seleccion);
  const elegidas = filas.flatMap((x) =>
    x.exacto && marcados.includes(clavePropuesta(x.linea, x.exacto))
      ? [partida(x.linea, x.exacto, x.pendiente / 100, "Referencia, fecha, cuenta e importe verificados")]
      : [],
  );
  const visible = filas.filter((r) => !filtro || r.estado === filtro);
  return (
    <>
      <AperturaBancaria datos={q.data} />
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
            {["Pendiente", "Propuesta", "Aclaración", "Parcial", "Vinculada", "Histórica"].map((x) => (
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
          onClick={() =>
            marcar(visible.flatMap((x) => (x.exacto ? [clavePropuesta(x.linea, x.exacto)] : [])).slice(0, 500))
          }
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
      {accion.isError && <p role="alert">No se confirmó la operación. {error}</p>}
      {accion.isSuccess && <p role="status">Revisión guardada.</p>}
      <TablaEvidencia filas={visible} moneda={moneda} marcados={marcados} marcar={marcar} setSeleccion={setSeleccion} />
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
          key={activa.linea.id + activa.linea.versionLinea}
          cuenta={cuenta}
          linea={activa.linea}
          datos={q.data}
          ocupado={accion.isPending || q.isFetching}
          enviar={(tipo, datos) => accion.mutate({ tipo, datos })}
        />
      )}
    </>
  );
}
