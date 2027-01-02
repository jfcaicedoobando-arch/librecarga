import { CircleCheck, CircleDashed } from "lucide-react";
import { CopiarUuidSoporte } from "./CopiarUuidSoporte";
import { uuidDelSoporte } from "../domain/cargosDirectos";
import { useAutorEvento } from "@/hooks/shared/useAutorEvento";
import { refPagoDeMovimiento, type RefPago } from "../domain/pagoDetalle";
import { BotonVerPago } from "./BotonVerPago";
import { ConceptoCobro } from "./ConceptoCobro";
import { DetallePagoSheet } from "./DetallePagoSheet";
import { type ReactNode, useState } from "react";
import { formatDate, formatFechaHoraTexto } from "@/lib/formatters";
import { limpiarConceptoBancario } from "../domain/conceptoBancario";
import { abonoProtegido, estadoAuxiliar } from "../domain/conciliacionPago";
import { bajaVinculada, centavos, resto, type Bandeja, type Linea } from "../domain/evidencia";
import { formatoImporteRevision as monto } from "../domain/import/importesRevision";
import { useApuntesHistorialBancario } from "../hooks/useRevisionMes";

function ResumenVinculoBancario({ linea, moneda, children }: { linea: Linea; moneda: string; children?: ReactNode }) {
  if (!linea.vinculos.length || bajaVinculada(linea)) return children;
  const pendiente = resto(linea);
  const uuid = uuidDelSoporte(linea.revision);
  const Icono = pendiente ? CircleDashed : CircleCheck;
  return (
    <div className="space-y-2 rounded-md border bg-muted/30 p-3 [overflow-wrap:anywhere]">
      <p className="flex items-center gap-2 font-semibold">
        <Icono aria-hidden className={pendiente ? "size-5" : "size-5 text-success"} />
        {pendiente ? "Cruce parcial" : "Vínculo bancario confirmado en LibreCarga"}
      </p>
      <p className="tabular-nums">
        Aplicado {monto((centavos(linea.importe) - pendiente) / 100, moneda)}
        {" · "}Pendiente {monto(pendiente / 100, moneda)}
      </p>
      {children}
      {linea.revision && (
        <div className="space-y-1 border-t pt-2">
          <p className="font-medium">{linea.revision.naturaleza} · {linea.revision.soporte}</p>
          <p className="whitespace-pre-wrap">{linea.revision.detalle}</p>
          {uuid && <CopiarUuidSoporte key={uuid} uuid={uuid} />}
        </div>
      )}
    </div>
  );
}

function AutorBancario({ id }: { id: string }) {
  const nombre = useAutorEvento(id);
  return nombre ?? <>usuario <span className="font-mono">{id.slice(0, 8)}</span></>;
}

export function HistorialBancario({ linea, moneda, cuenta, movimientos }: {
  linea: Linea; moneda: string; cuenta: string; movimientos: Bandeja["movimientos"];
}) {
  const [abierto, abrir] = useState(false);
  const [pago, verPago] = useState<RefPago | null>(null);
  const historial = linea.historial;
  const activos = new Set(linea.vinculos.map(v => v.id));
  const fechas = historial?.flatMap((registro) => {
    const activo = activos.has(registro.id) && !registro.baja;
    const sinConcepto = !movimientos.some(mov => mov.id === registro.movimiento && mov.concepto);
    return registro.fecha && (activo || (abierto && sinConcepto)) ? [registro.fecha] : [];
  }).sort();
  const { data: apuntes } = useApuntesHistorialBancario(cuenta, fechas?.[0], fechas?.at(-1));
  if (!historial?.length) return <ResumenVinculoBancario linea={linea} moneda={moneda} />;
  const vinculados = apuntes?.filter(m => (abonoProtegido(m) || refPagoDeMovimiento(m)) && historial.some(
    r => activos.has(r.id) && !r.baja && r.movimiento === m.id,
  ));
  return (
    <>
      <ResumenVinculoBancario linea={linea} moneda={moneda}>
        {vinculados?.map(m => {
          const concepto = limpiarConceptoBancario(m.concepto);
          const distinto = concepto && concepto !== limpiarConceptoBancario(linea.concepto);
          return (
            <div key={m.id} className="flex flex-wrap items-center justify-between gap-2">
              <ConceptoCobro cobro={m.cobroVigente} concepto={distinto ? m.concepto : null}>
                {distinto && <span className="min-w-0 [overflow-wrap:anywhere]">Auxiliar · {concepto}</span>}
              </ConceptoCobro>
              {abonoProtegido(m) ? <span className="font-medium">{estadoAuxiliar(m)}</span>
                : <BotonVerPago movimiento={m} onVerPago={verPago} />}
            </div>
          );
        })}
      </ResumenVinculoBancario>
      {pago && <DetallePagoSheet ref_pago={pago} onOpenChange={abierto => { if (!abierto) verPago(null); }} />}
      <details className="rounded-md border p-3 text-body-sm" onToggle={(event) => abrir(event.currentTarget.open)}>
        <summary className="flex min-h-11 cursor-pointer items-center font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-0">
          Historial del vínculo
        </summary>
        <div className="mt-2">
          {historial.map((registro) => {
            const apunte = apuntes?.find(m => m.id === registro.movimiento);
            const cobro = activos.has(registro.id) && !registro.baja && !registro.reverso && apunte?.cobroVigente;
            const concepto = cobro ? `${cobro.folio} · ${cobro.cliente}` : limpiarConceptoBancario(
              movimientos.find(m => m.id === registro.movimiento)?.concepto || apunte?.concepto);
            return (
              <div key={registro.id} className="space-y-1 border-t py-2 [overflow-wrap:anywhere]">
                <p className="font-medium tabular-nums">
                  {registro.reverso ? <>Reversión de <span className="font-mono">{registro.reverso.slice(0, 8)}</span></> : <>Vínculo <span className="font-mono">{registro.id.slice(0, 8)}</span></>}
                  {" · "}{monto(registro.importe, moneda)}
                </p>
                <p className="text-muted-foreground">
                  {formatFechaHoraTexto(registro.creado)} · <AutorBancario id={registro.autor} />
                </p>
                <p>
                  {concepto || "Apunte del auxiliar"}
                  {registro.fecha && ` · ${formatDate(registro.fecha)}`}
                  {registro.referencia && <> · Ref. <span className="font-mono">{registro.referencia}</span></>}
                </p>
                <p>{registro.motivo}</p>
                {registro.baja && <p>Apunte dado de baja el {formatDate(registro.baja)}.</p>}
                {registro.cobros.map((p) => (
                  <p key={`${registro.id}-${p.fechaPago}-${p.estadoRep}-${p.timbrado ?? "sin"}`}>
                    Pago {formatDate(p.fechaPago)} · REP {p.estadoRep} ·{" "}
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
    </>
  );
}
