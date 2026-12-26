import { useId, useState } from "react";
import { formatFechaHoraTexto } from "@/lib/formatters";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import type { AccionBanco, Bandeja, Linea } from "../domain/evidencia";
import { formatoImporteRevision as monto } from "../domain/import/importesRevision";
import { useContrapartes } from "../hooks/useRevisionMes";

export function AperturaBancaria({ datos }: { datos: Bandeja }) {
  return (
    <div className="space-y-1 text-body-sm">
      {datos.inicioIntercambio && <p>Inicio del intercambio con LibrePaq · {datos.inicioIntercambio}</p>}
      {datos.corte && <p>Inicio operativo de esta cuenta · {datos.corte} (incluido)</p>}
      {datos.aperturas?.map((item) => {
        const diferencia =
          item.auxiliar == null ? null : (Math.round(item.banco * 100) - Math.round(item.auxiliar * 100)) / 100;
        return (
          <div key={item.desde} className="space-y-1 rounded-md border p-3">
            {item.compararDesde && item.aperturaPdf != null && (
              <p>
                El PDF comienza el {item.desde} con {monto(item.aperturaPdf, datos.moneda)}. Para comparar
                al inicio operativo se incluyen sólo los movimientos del banco anteriores a {item.compararDesde}.
              </p>
            )}
            <p className="font-medium">
              Apertura al {item.compararDesde ?? item.desde} · banco {monto(item.banco, datos.moneda)}
            </p>
            {diferencia === null ? (
              <p>Sin saldo comparable en el auxiliar. Revisa la apertura histórica con el despacho en LibrePaq.</p>
            ) : (
              <>
                <p>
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

export function HistorialBancario({ linea, moneda }: { linea: Linea; moneda: string }) {
  if (!linea.historial?.length) return null;
  return (
    <details className="rounded-md border p-3">
      <summary className="cursor-pointer font-medium">Vínculos, reversiones y REP</summary>
      <p>Vincular evidencia conserva la cartera y los saldos. La emisión del REP se revisa en Cobranza.</p>
      {linea.historial.map((registro) => (
        <div key={registro.id} className="space-y-1 border-t py-2">
          <p>
            {registro.reverso
              ? "Reversión de " + registro.reverso.slice(0, 8)
              : "Vínculo " + registro.id.slice(0, 8)}
            {" · "}
            {formatFechaHoraTexto(registro.creado)} · usuario {registro.autor.slice(0, 8)}
          </p>
          <p>
            Apunte {registro.fecha} · {registro.referencia} · {monto(registro.importe, moneda)} · {registro.motivo}
          </p>
          {registro.baja && <p>Apunte dado de baja el {registro.baja}.</p>}
          {registro.cobros.map((p, i) => (
            <p key={i}>
              Pago {p.fechaPago} · REP {p.estadoRep} ·{" "}
              {p.timbrado ? "timbrado " + formatFechaHoraTexto(p.timbrado) : "sin fecha de timbrado"}
            </p>
          ))}
        </div>
      ))}
    </details>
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
        Contraparte en {actual.otraCuenta} · {actual.otraFecha} ·{" "}
        {monto(actual.otroImporte ?? null, actual.otraMoneda ?? "")}
        {actual.tipo_cambio ? " · " + actual.tipo_cambio + " MXN por USD" : ""}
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
      <p>Comprueba ambas cuentas contra la orden. Relacionarlas conserva los saldos y los vínculos con el auxiliar.</p>
      <div className="space-y-1">
        <Label htmlFor={selectId}>Contraparte del traspaso</Label>
        <Select value={elegida || SIN_ELEGIR} onValueChange={(v) => { elegir(v === SIN_ELEGIR ? "" : v); indicar(""); }}>
          <SelectTrigger id={selectId}><SelectValue placeholder="Selecciona el otro movimiento" /></SelectTrigger>
          <SelectContent>
            <SelectItem value={SIN_ELEGIR}>Selecciona el otro movimiento</SelectItem>
            {opciones.data.map((x) => (
              <SelectItem key={x.id} value={x.id + x.versionLinea}>
                {x.cuenta} · {x.fecha} · {monto(x.importe, x.moneda)} · {x.referencia} {x.concepto}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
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
