import { RemesasLote } from "./RemesasLote";
import { Link } from "react-router";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { formatCurrency, formatDate } from "@/lib/formatters";
import type { DatosLote } from "../services/revisionLote";
import type { DepositoLote } from "../domain/enlaceLote";
import { DepositoSolicitado } from "./DepositoSolicitado";

const bloqueos = {
  equilibrado: "El importe del auxiliar coincide con las aplicaciones vigentes.",
  origen: "El lote tiene importes o vínculos incompatibles. Revisa el origen con Contabilidad.",
  reemplazo: "Falta una coincidencia única por factura, fecha, cuenta, moneda e importe. Revisa los cobros individuales.",
  vinculo: "Hay movimientos vinculados al estado bancario. Solicita una revisión de Contabilidad.",
  fiscal: "Hay comprobantes en proceso o incompatibles. Verifica su estado antes de corregir.",
  periodo: "Revisa el cierre del periodo y la fecha de apertura de la cuenta.",
  pausa: "Coordina la revisión con Contabilidad. Se requiere el puente en pausa y sin reconstrucción activa.",
};

type FilaLote = DatosLote["aplicaciones"][number];

function destinoAplicacion(fila: FilaLote, bloqueo: DatosLote["bloqueo"]) {
  if (!fila.baja) return fila.pago;
  if (!fila.individual || bloqueo === "reemplazo" || bloqueo === "origen") return null;
  return fila.reemplazo;
}

function Aplicacion({ fila, moneda, bloqueo }: {
  fila: FilaLote; moneda: string; bloqueo: DatosLote["bloqueo"];
}) {
  const pago = destinoAplicacion(fila, bloqueo);
  const enlace = "/facturacion/" + fila.factura + "?tab=cobros" + (pago ? "#cobro-" + pago : "");
  return (
    <li className="space-y-1 border-t py-2">
      <div className="flex flex-wrap justify-between gap-1">
        <Link className="inline-flex min-h-11 items-center font-medium text-primary underline md:min-h-8" to={enlace}>
          {fila.folio} · {pago ? fila.baja ? "Ver reemplazo" : "Ver cobro" : "Revisar factura"}
        </Link>
        <span className="tabular-nums">{formatCurrency(fila.monto, moneda)}</span>
      </div>
      <p>{fila.baja ? pago ? "Baja del lote → cobro individual" : "Baja sin reemplazo confirmado" : "En el lote"}
        {pago && (fila.folioRep ? " · REP P" + fila.folioRep : " · REP " + (fila.rep ?? "por verificar"))}
      </p>
      <details className="text-body-sm text-muted-foreground">
        <summary className="cursor-pointer">Identificadores</summary>
        <div className="break-all">
          <p>UUID de factura · {fila.uuid ?? "Sin UUID"}</p>
          <p>Aplicación original · {fila.pago}</p>
          {fila.baja && <p>Cobro individual · {pago || "Sin coincidencia única"}</p>}
        </div>
      </details>
    </li>
  );
}

export function ResumenLote({ vista: v, deposito }: { vista: DatosLote; deposito?: DepositoLote }) {
  const monto = (n: number) => formatCurrency(n, v.moneda);
  return (
    <div className="lc-comparison space-y-2 text-body-sm">
      <SectionHeading as="h3" variant="subsection">Revisión del lote · {formatDate(v.fecha)}</SectionHeading>
      <p>{v.banco} · Original {monto(v.original)}</p>
      <dl className="grid grid-cols-[1fr_auto] gap-1 tabular-nums">
        <dt>En el auxiliar</dt><dd className="text-right">{monto(v.auxiliar)}</dd>
        <dt>Aplicaciones vigentes</dt><dd className="text-right">{monto(v.vigente)}</dd>
        <dt className="font-medium">{v.diferencia > 0 ? "Exceso del auxiliar" : "Diferencia"}</dt><dd className="text-right font-semibold">{monto(v.diferencia)}</dd>
      </dl>
      {deposito ? <DepositoSolicitado vista={v} deposito={deposito} /> :
        <p className="text-muted-foreground">Banco por cotejar. Abre el depósito en Conciliación para comparar el importe del lote con el PDF.</p>}
      {v.bajas > 0 && <>
        <p>Las bajas dejaron de formar parte del lote. Cada reemplazo es un cobro individual y se cuenta una sola vez.</p>
        <RemesasLote key={v.revision} vista={v} />
      </>}
      {v.bloqueo ? <p role="status">{bloqueos[v.bloqueo]}</p> :
        <p>Si se confirma una corrección, el abono del lote quedará en <strong>{monto(v.vigente)}</strong>. Se conservan los cobros individuales, las facturas y sus REP. La vinculación con el PDF se revisa aparte.</p>}
      {[true, false].map(baja => {
        const filas = v.aplicaciones.filter(a => a.baja === baja);
        if (!filas.length) return null;
        return (
          <details key={String(baja)} className="border-t">
            <summary className="cursor-pointer py-3 font-medium">{baja ? "Bajas y reemplazos" : "Aplicaciones vigentes"} ({filas.length})</summary>
            <ul>{filas.map(fila => <Aplicacion key={fila.pago} fila={fila} moneda={v.moneda} bloqueo={v.bloqueo} />)}</ul>
          </details>
        );
      })}
    </div>
  );
}
