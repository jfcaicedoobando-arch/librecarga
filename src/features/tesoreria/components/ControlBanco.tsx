import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { formatDate } from "@/lib/formatters";
import type { AccionBanco, Bandeja, Linea } from "../domain/evidencia";
import { formatoImporteRevision as monto } from "../domain/import/importesRevision";
import { useContrapartes } from "../hooks/useRevisionMes";

export function AperturaBancaria({ datos }: { datos: Bandeja }) {
  return (
    <div className="space-y-1 text-body-sm">
      {datos.inicioIntercambio && <p>Inicio del intercambio con LibrePaq · {formatDate(datos.inicioIntercambio)}</p>}
      {datos.corte && <p>Inicio operativo de esta cuenta · {formatDate(datos.corte)} (incluido)</p>}
      {datos.aperturas?.map((item) => {
        const diferencia =
          item.auxiliar == null ? null : (Math.round(item.banco * 100) - Math.round(item.auxiliar * 100)) / 100;
        return (
          <div key={item.desde} className="space-y-1 rounded-md border p-3">
            {item.compararDesde && item.aperturaPdf != null && (
              <p>
                El PDF comienza el {formatDate(item.desde)} con {monto(item.aperturaPdf, datos.moneda)}. Para comparar
                al inicio operativo se incluyen sólo los movimientos del banco anteriores a {formatDate(item.compararDesde)}.
              </p>
            )}
            <p className="font-medium tabular-nums">
              Apertura al {formatDate(item.compararDesde ?? item.desde)} · banco {monto(item.banco, datos.moneda)}
            </p>
            {diferencia === null ? (
              <p>Sin saldo comparable en el auxiliar. Revisa la apertura histórica con el despacho en LibrePaq.</p>
            ) : (
              <>
                <p className="tabular-nums">
                  Auxiliar {monto(item.auxiliar, datos.moneda)} · diferencia banco menos auxiliar{" "}
                  {monto(diferencia, datos.moneda)}
                </p>
                {item.alCorte != null && (
                  <p role="alert" className="text-body-sm text-warning">
                    Al cierre anterior el auxiliar incluía movimientos con baja posterior. Su saldo al corte era{" "}
                    {monto(item.alCorte, datos.moneda)}. Revisa sus fechas de baja antes de explicar la diferencia.
                  </p>
                )}
                {diferencia !== 0 && (
                  <p>
                    Compara el cierre anterior y los movimientos pendientes de esta cuenta. La diferencia se
                    conserva sin ajustes automáticos.
                  </p>
                )}
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}

type TraspasoProps = {
  cuenta: string;
  linea: Linea;
  moneda: string;
  motivo: string;
  enviar: (tipo: AccionBanco, datos: object) => void;
};
export function TraspasoBanco(props: TraspasoProps) {
  const { linea, motivo, enviar } = props;
  const actual = linea.revision;
  if (!actual?.contraparte) return <ElegirContraparte {...props} />;
  return (
    <div className="space-y-2">
      <p>
        Contraparte en {actual.otraCuenta} · {actual.otraFecha ? formatDate(actual.otraFecha) : "—"} ·{" "}
        {monto(actual.otroImporte ?? null, actual.otraMoneda ?? "")}
        {actual.tipo_cambio ? " · " + actual.tipo_cambio.toFixed(8) + " MXN por USD" : ""}
      </p>
      <Button
        type="button"
        variant="outline"
        disabled={!motivo.trim() || motivo.trim() === actual.detalle}
        onClick={() =>
          enviar("separar", {
            linea: linea.id,
            versionLinea: linea.versionLinea,
            contraparte: actual.contraparte,
            detalle: motivo,
          })
        }
      >
        Separar traspaso con justificación
      </Button>
    </div>
  );
}

function ElegirContraparte({ cuenta, linea, moneda, motivo, enviar }: TraspasoProps) {
  const selectId = useId();
  const tcId = useId();
  const opciones = useContrapartes(cuenta, linea.id);
  const [elegida, elegir] = useState("");
  const [tipo, indicar] = useState("");
  const candidata = opciones.data?.find((x) => x.id + x.versionLinea === elegida);
  const cambio = !!candidata && candidata.moneda !== moneda;
  if (opciones.isError) return <Button type="button" variant="outline" onClick={() => void opciones.refetch()}>Volver a consultar contrapartes</Button>;
  if (!opciones.data) return <p role="status">Buscando el otro extremo del traspaso…</p>;
  if (!opciones.data.length) return <p>Sin contraparte disponible. Revisa el otro estado bancario o guarda una aclaración.</p>;
  const SIN_ELEGIR = "__none__";
  return (
    <div className="space-y-2">
      <p>Relacionar sólo identifica las dos líneas del banco. Conserva los saldos y los vínculos con el auxiliar.</p>
      <div className="min-w-0 space-y-1">
        <Label htmlFor={selectId}>Contraparte del traspaso</Label>
        <Select value={elegida || SIN_ELEGIR} onValueChange={(v) => { elegir(v === SIN_ELEGIR ? "" : v); indicar(""); }}>
          <SelectTrigger id={selectId} className="h-auto min-h-10 w-full min-w-0 whitespace-normal text-left [&>span]:line-clamp-none [&>span]:[overflow-wrap:anywhere]"><SelectValue placeholder="Selecciona el otro movimiento" /></SelectTrigger>
          <SelectContent className="max-w-[calc(100vw-2rem)]">
            <SelectItem value={SIN_ELEGIR}>Selecciona el otro movimiento</SelectItem>
            {opciones.data.map((x) => (
              <SelectItem key={x.id} value={x.id + x.versionLinea} className="whitespace-normal [overflow-wrap:anywhere]">
                {x.cuenta} · {formatDate(x.fecha)} · {monto(x.importe, x.moneda)} · {x.referencia} {x.concepto}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {candidata && <p className="text-body-sm [overflow-wrap:anywhere]">
        Referencia de la contraparte · <span className="font-mono">{candidata.referencia || "Sin referencia"}</span>
      </p>}
      {cambio && (
        <div className="space-y-1">
          <Label htmlFor={tcId}>Tipo de cambio documentado (MXN por USD)</Label>
          <Input
            id={tcId}
            type="number"
            aria-label="Tipo de cambio documentado (MXN por USD)"
            min={0}
            step="0.00000001"
            value={tipo}
            onChange={(e) => indicar(e.target.value)}
          />
        </div>
      )}
      <Button
        type="button"
        disabled={!candidata || !motivo.trim() || opciones.isFetching || (cambio && !(Number(tipo) > 0))}
        onClick={() =>
          candidata &&
          enviar("traspasar", {
            linea: linea.id,
            versionLinea: linea.versionLinea,
            detalle: motivo,
            contraparte: candidata.id,
            versionOtra: candidata.versionLinea,
            tipoCambio: cambio ? Number(tipo) : null,
          })
        }
      >
        Relacionar ambos movimientos
      </Button>
    </div>
  );
}
