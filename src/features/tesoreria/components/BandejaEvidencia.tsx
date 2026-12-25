import { useRevisionMes } from "../hooks/useRevisionMes";
import { useId, useState } from "react";
import { TablaEvidencia } from "./TablaEvidencia";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { MonthPickerMx } from "@/components/ui/month-picker-mx";
import { todayLocalISO } from "@/lib/date/today";
import { propuestas, partida, clavePropuesta, etiquetaEstado } from "../domain/evidencia";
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
  const periodoId = useId();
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
        Registrado indica que el movimiento existe en el auxiliar. Vinculado al banco requiere un cruce
        confirmado. Consulta en LibrePaq si el despacho lo verificó en contabilidad.
      </p>
      <div className="max-w-xs space-y-1">
        <Label htmlFor={periodoId}>Periodo</Label>
        <MonthPickerMx id={periodoId} value={mes} clearable={false} onChange={setMes} />
      </div>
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
  if (q.isError) return (
    <div className="space-y-2">
      <p role="alert">No se pudieron consultar los movimientos de esta cuenta. {errorConsulta}</p>
      <Button type="button" variant="outline" size="sm" disabled={q.isFetching} onClick={() => void q.refetch()}>
        Reintentar consulta de movimientos
      </Button>
    </div>
  );
  if (!q.data) return <p role="status">Consultando evidencia…</p>;
  const { moneda } = q.data;
  const filas = propuestas(q.data);
  const visible = filas.filter((r) => !filtro || r.estado === filtro);
  const activa = visible.find((x) => x.linea.id === seleccion);
  const elegidas = visible.flatMap((x) =>
    x.exacto && marcados.includes(clavePropuesta(x.linea, x.exacto))
      ? [partida(x.linea, x.exacto, x.pendiente / 100, "Referencia, fecha, cuenta e importe verificados")]
      : [],
  );
  return (
    <>
      <AperturaBancaria datos={q.data} />
      {filas.some(x => x.estado === "Revisar baja") && (
        <p role="alert" className="rounded-md border border-warning/60 p-3 text-body-sm">
          Hay vínculos con apuntes dados de baja. Filtra por «Revisar baja» y abre el detalle antes de dar
          por conciliado el periodo. El importe continúa reservado hasta que se revierta el vínculo.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <label>
          Estado{" "}
          <select
            value={filtro}
            onChange={(e) => {
              setFiltro(e.target.value);
              setSeleccion("");
              marcar([]);
            }}
          >
            <option value="">Todos</option>
            {["Pendiente", "Propuesta", "Aclaración", "Parcial", "Vinculada", "Histórica", "Revisar baja"].map((x) => (
              <option key={x} value={x}>{etiquetaEstado(x)}</option>
            ))}
          </select>
        </label>
        <span>
          {visible.length} {visible.length === 1 ? "línea" : "líneas"} · {q.data.moneda}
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
