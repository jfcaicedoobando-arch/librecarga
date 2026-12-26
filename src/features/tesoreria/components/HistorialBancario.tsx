import { useState } from "react";
import { formatFechaHoraTexto } from "@/lib/formatters";
import { limpiarConceptoBancario } from "../domain/conceptoBancario";
import { bajaVinculada, centavos, resto, type Bandeja, type Linea } from "../domain/evidencia";
import { formatoImporteRevision as monto } from "../domain/import/importesRevision";
import { useApuntesHistorialBancario } from "../hooks/useRevisionMes";

export function ResumenVinculoBancario({ linea, moneda }: { linea: Linea; moneda: string }) {
  if (!linea.vinculos.length || bajaVinculada(linea)) return null;
  const pendiente = resto(linea);
  return (
    <div className="space-y-1 rounded-md border bg-muted/30 p-3">
      <p className="font-medium">{pendiente ? "Cruce parcial" : "Vinculado al banco"}</p>
      <p className="tabular-nums">
        Aplicado {monto((centavos(linea.importe) - pendiente) / 100, moneda)}
        {" · "}Pendiente {monto(pendiente / 100, moneda)}
      </p>
    </div>
  );
}

export function HistorialBancario({ linea, moneda, cuenta, movimientos }: {
  linea: Linea; moneda: string; cuenta: string; movimientos: Bandeja["movimientos"];
}) {
  const [abierto, abrir] = useState(false);
  const historial = linea.historial;
  const fechas = abierto ? historial?.flatMap((registro) =>
    registro.fecha && !movimientos.some((mov) => mov.id === registro.movimiento && mov.concepto)
      ? [registro.fecha] : []).sort() : undefined;
  const { data: apuntes } = useApuntesHistorialBancario(cuenta, fechas?.[0], fechas?.at(-1));
  if (!historial?.length) return null;
  return (
    <details className="rounded-md border p-3" onToggle={(event) => abrir(event.currentTarget.open)}>
      <summary className="cursor-pointer font-medium focus-visible:outline-2 focus-visible:outline-ring">
        Historial del vínculo
      </summary>
      <div className="mt-2">
        {historial.map((registro) => {
          const concepto = limpiarConceptoBancario(movimientos.find((mov) => mov.id === registro.movimiento)?.concepto
            || apuntes?.find((mov) => mov.id === registro.movimiento)?.concepto);
          return (
            <div key={registro.id} className="space-y-1 border-t py-2 [overflow-wrap:anywhere]">
              <p className="font-medium">
                {registro.reverso ? `Reversión de ${registro.reverso.slice(0, 8)}` : `Vínculo ${registro.id.slice(0, 8)}`}
                {" · "}{monto(registro.importe, moneda)}
              </p>
              <p className="text-muted-foreground">
                {formatFechaHoraTexto(registro.creado)} · usuario {registro.autor.slice(0, 8)}
              </p>
              <p>
                {concepto || "Apunte del auxiliar"}
                {registro.fecha && ` · ${registro.fecha}`}
                {registro.referencia && ` · Ref. ${registro.referencia}`}
              </p>
              <p>{registro.motivo}</p>
              {registro.baja && <p>Apunte dado de baja el {registro.baja}.</p>}
              {registro.cobros.map((p, i) => (
                <p key={i}>
                  Pago {p.fechaPago} · REP {p.estadoRep} ·{" "}
                  {p.timbrado ? "timbrado " + formatFechaHoraTexto(p.timbrado) : "sin fecha de timbrado"}
                </p>
              ))}
            </div>
          );
        })}
        {historial.some((registro) => registro.cobros.length > 0) && (
          <p className="text-muted-foreground">La emisión del REP se revisa en Cobranza.</p>
        )}
      </div>
    </details>
  );
}
