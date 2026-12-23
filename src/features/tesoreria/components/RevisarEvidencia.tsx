import { formatoImporteRevision } from "../domain/import/importesRevision";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  bajaVinculada,
  fechaHistorica,
  naturalezas,
  soportes,
  type AccionBanco,
  type Bandeja,
  type Linea,
} from "../domain/evidencia";
import { HistorialBancario, TraspasoBanco } from "./ControlBanco";

import { DistribuirEvidencia } from "./DistribuirEvidencia";

interface Props {
  cuenta: string;
  datos: Bandeja;
  linea: Linea;
  ocupado: boolean;
  enviar: (tipo: AccionBanco, datos: object) => void;
}
function periodoCerrado(datos: Bandeja, linea: Linea) {
  return !!datos.cierre && linea.fecha <= datos.cierre;
}
function opcionales(linea: Linea) {
  return {
    historica: !!linea.revision?.historica,
    relacionada: !!linea.revision?.contraparte,
    aclaracion: !!linea.revision?.aclaracion,
  };
}
function MarcaHistorica({ previa, manual, asignar, bloqueada }: {
  previa: boolean;
  manual: boolean;
  asignar: (valor: boolean) => void;
  bloqueada: boolean;
}) {
  return (
    <>
      <label className="block">
        <input
          type="checkbox"
          checked={previa || manual}
          disabled={previa || bloqueada}
          onChange={(e) => asignar(e.target.checked)}
        />{" "}
        Operación histórica para cotejar en LibrePaq
      </label>
      {previa && (
        <p>
          El saldo de apertura ya incluye la actividad previa al inicio operativo. Si el cobro está sin cuenta o
          aparece en otra, pide al despacho cotejar el depósito, la factura, el REP y la póliza antes de corregir.
          Evita registrar otro abono. Puedes documentar un traspaso entre estados sin aplicar dinero al auxiliar.
        </p>
      )}
      {(previa || manual) && (
        <p>
          Conserva la evidencia aquí y coteja el registro previo con el despacho en LibrePaq sin duplicarlo en
          LibreCarga.
        </p>
      )}
    </>
  );
}
export function RevisarEvidencia({ cuenta, datos, linea: l, ocupado, enviar }: Props) {
  const anterior = l.revision ?? {
    naturaleza: naturalezas[0],
    soporte: soportes[0],
    aclaracion: false,
    detalle: "",
  };
  const [naturaleza, setNaturaleza] = useState(anterior.naturaleza);
  const [soporte, setSoporte] = useState(anterior.soporte);
  const [aclaracion, aclarar] = useState(anterior.aclaracion);
  const previas = opcionales(l);
  const previaAlInicio = fechaHistorica(datos, l.fecha);
  const [historica, asignarHistorica] = useState(previas.historica);
  const [detalle, anotar] = useState(anterior.detalle);
  const relacionada = previas.relacionada;
  const traspaso = naturaleza === "Traspaso";
  const cerrado = periodoCerrado(datos, l);
  const mostrarPar = traspaso && !historica && !cerrado;
  const baja = bajaVinculada(l);
  return (
    <fieldset disabled={ocupado || cerrado} className="space-y-3 rounded-md border p-3 text-body-sm">
      <legend>
        {l.fecha} · {l.referencia} · {formatoImporteRevision(l.importe, datos.moneda)} · {l.archivo} · ocurrencia{" "}
        {l.ocurrencia}
      </legend>
      {previas.aclaracion && <p>Para aplicar, resuelve la aclaración y guarda la clasificación.</p>}
      {cerrado && <p>Periodo cerrado</p>}
      {baja && <p role="alert">
        Un apunte vinculado se dio de baja el {baja}. Revisa el historial y el comprobante con el despacho.
        Si procede, revierte el vínculo con justificación antes de volver a distribuir el importe.
      </p>}
      <HistorialBancario linea={l} moneda={datos.moneda} />
      <p>Identifica primero la operación y su soporte. El despacho evalúa el tratamiento fiscal en LibrePaq.</p>
      <div className="flex flex-wrap gap-3">
        <label>
          Naturaleza{" "}
          <select disabled={relacionada} value={naturaleza} onChange={(e) => setNaturaleza(e.target.value)}>
            {naturalezas.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
        <label>
          Soporte{" "}
          <select disabled={relacionada} value={soporte} onChange={(e) => setSoporte(e.target.value)}>
            {soportes.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
        <label>
          <input
            type="checkbox"
            disabled={relacionada}
            checked={aclaracion}
            onChange={(e) => aclarar(e.target.checked)}
          />{" "}
          En aclaración
        </label>
      </div>
      <MarcaHistorica
        previa={previaAlInicio}
        manual={historica}
        asignar={asignarHistorica}
        bloqueada={relacionada || !!l.vinculos.length}
      />
      <label className="block">
        Justificación, orden o referencia del soporte
        <input
          className="block w-full rounded border p-2"
          value={detalle}
          onChange={(e) => anotar(e.target.value)}
        />
      </label>
      {mostrarPar && (
        <TraspasoBanco cuenta={cuenta} linea={l} moneda={datos.moneda} motivo={detalle} enviar={enviar} />
      )}
      {!relacionada && (
        <Button
          variant="outline"
          size="sm"
          disabled={!detalle.trim() || (traspaso && !aclaracion)}
          onClick={() =>
            enviar("clasificar", {
              linea: l.id,
              versionLinea: l.versionLinea,
              naturaleza,
              soporte,
              aclaracion,
              detalle,
              historica,
            })
          }
        >
          Guardar clasificación
        </Button>
      )}
      {l.vinculos.map((v) => (
        <p key={v.id}>
          {formatoImporteRevision(v.importe, datos.moneda)} · {v.motivo} · {v.movimiento}
          <Button
            size="sm"
            variant="outline"
            disabled={!detalle.trim() || detalle === v.motivo}
            onClick={() => enviar("revertir", { partidas: [{ vinculo: v.id, motivo: detalle }] })}
          >
            Revertir con justificación
          </Button>
        </p>
      ))}
      {!baja && !previaAlInicio && !historica && (
        <DistribuirEvidencia linea={l} datos={datos} enviar={enviar} detalle={detalle} aclaracion={aclaracion} />
      )}
    </fieldset>
  );
}
