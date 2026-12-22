import { formatoImporteRevision } from "../domain/import/importesRevision";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  centavos,
  libre,
  naturalezas,
  partida,
  resto,
  soportes,
  type Bandeja,
  type Linea,
} from "../domain/evidencia";
interface Props {
  datos: Bandeja;
  linea: Linea;
  ocupado: boolean;
  enviar: (tipo: "confirmar" | "revertir" | "clasificar", datos: object) => void;
}
export function RevisarEvidencia({ datos, linea: l, ocupado, enviar }: Props) {
  const anterior = l.revision ?? {
    naturaleza: naturalezas[0],
    soporte: soportes[0],
    aclaracion: false,
    detalle: "",
  };
  const [naturaleza, setNaturaleza] = useState(anterior.naturaleza);
  const [soporte, setSoporte] = useState(anterior.soporte);
  const [aclaracion, aclarar] = useState(anterior.aclaracion);
  const [detalle, anotar] = useState(anterior.detalle);
  const [montos, aplicar] = useState<Record<string, string>>({});
  const opciones = datos.movimientos.filter((m) => Math.sign(m.importe) === Math.sign(l.importe));
  const partidas = opciones
    .filter((m) => Number(montos[m.id]) > 0)
    .map((m) => partida(l, m, Number(montos[m.id]), detalle));
  const total = partidas.reduce((a, x) => a + centavos(x.importe), 0);
  const saldo = resto(l) - total;
  const invalida =
    l.revision?.aclaracion ||
    aclaracion ||
    opciones.some((m) => montos[m.id] && (+montos[m.id] < 0 || centavos(+montos[m.id]) > libre(m)));
  const cerrado = !!datos.cierre && l.fecha <= datos.cierre;
  return (
    <fieldset disabled={ocupado || cerrado} className="space-y-3 rounded-md border p-3 text-body-sm">
      <legend>
        {l.fecha} · {l.referencia} · {formatoImporteRevision(l.importe, datos.moneda)} · {l.archivo} · ocurrencia{" "}
        {l.ocurrencia}
      </legend>
      {l.revision?.aclaracion && <p>Para aplicar, resuelve la aclaración y guarda la clasificación.</p>}
      {cerrado && <p>Periodo cerrado</p>}
      <div className="flex flex-wrap gap-3">
        <label>
          Naturaleza{" "}
          <select value={naturaleza} onChange={(e) => setNaturaleza(e.target.value)}>
            {naturalezas.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
        <label>
          Soporte{" "}
          <select value={soporte} onChange={(e) => setSoporte(e.target.value)}>
            {soportes.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
        <label>
          <input type="checkbox" checked={aclaracion} onChange={(e) => aclarar(e.target.checked)} /> En aclaración
        </label>
      </div>
      <label className="block">
        Justificación, orden o referencia del soporte
        <input
          className="block w-full rounded border p-2"
          value={detalle}
          onChange={(e) => anotar(e.target.value)}
        />
      </label>
      <Button
        variant="outline"
        size="sm"
        disabled={!detalle.trim()}
        onClick={() => enviar("clasificar", { linea: l.id, naturaleza, soporte, aclaracion, detalle })}
      >
        Guardar clasificación
      </Button>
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
      {resto(l) > 0 && (
        <>
          <p>
            Distribuye entre apuntes existentes del mismo sentido. Comprueba el beneficiario y la fecha antes de
            vincular.
          </p>
          <div className="max-h-52 overflow-auto">
            {opciones.map((m) => (
              <label key={m.id} className="flex items-center justify-between gap-2 border-b py-1">
                {m.fecha} · {m.referencia} {m.concepto} · disponible {formatoImporteRevision(libre(m) / 100, datos.moneda)}
                <input
                  className="w-32 rounded border p-1"
                  type="number"
                  min={0}
                  max={libre(m) / 100}
                  step="0.01"
                  value={montos[m.id] ?? ""}
                  onChange={(e) => aplicar({ ...montos, [m.id]: e.target.value })}
                />
              </label>
            ))}
          </div>
          <p>
            Por aplicar {formatoImporteRevision(saldo / 100, datos.moneda)}
          </p>
          <Button
            disabled={invalida || !detalle.trim() || !total || saldo < 0 || !!l.revision?.aclaracion}
            onClick={() => enviar("confirmar", { modo: "remesa", partidas })}
          >
            Confirmar distribución de {formatoImporteRevision(total / 100, datos.moneda)}
          </Button>
        </>
      )}
    </fieldset>
  );
}
