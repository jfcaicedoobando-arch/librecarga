import { Link } from "react-router";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { formatDate, formatFechaHora, formatNumber } from "@/lib/formatters";
import type { ConsolidacionMcp } from "../../domain/consolidacionMcp";
import { formatoImporteRevision as monto } from "../../domain/import/importesRevision";
import type { DetalleMcp } from "../../services/mcp";

const enlace = "text-primary underline underline-offset-2";
const tipoCambio = (valor: number) => formatNumber(valor, { minimumFractionDigits: 2, maximumFractionDigits: 8 });

function Expediente({ resumen: r, origen }: { resumen: ConsolidacionMcp; origen: boolean }) {
  const id = origen ? r.origen : r.destino;
  const factura = origen ? r.facturaOrigen : r.facturaDestino;
  return (
    <div className="min-w-0 space-y-2 rounded-md border p-3">
      <dt className="font-medium">{origen ? "Origen · Cancelar por duplicidad" : "Destino · Conservar"}
        <Link target="_blank" rel="noopener noreferrer" className={"block py-1 " + enlace} to={"/embarques/" + id}>{origen ? r.expedienteOrigen : r.expedienteDestino}</Link>
      </dt>
      <dd>
        <Link target="_blank" rel="noopener noreferrer" className={enlace} to={"/compras/facturas/" + factura}>{origen ? r.folioOrigen : r.folioDestino}</Link>
        {" · "}{origen ? "Conservar en destino" : "Cancelar la compra duplicada"}
      </dd>
      <dd>
        {origen ? "Pago original" : "Registro duplicado"} · {formatDate(origen ? r.fecha : r.fechaDuplicado)}
        <strong className="block">{monto(r.importe, r.moneda)}</strong>
      </dd>
      <dd>Flete {origen ? "por retirar" : "que se conserva"} · {monto(origen ? r.importeCostoOrigen : r.importe, r.moneda)}
        <span className="block">Tipo de cambio · {tipoCambio(origen ? r.tipoCambioOrigen : r.tipoCambioDestino)} MXN por USD</span>
      </dd>
      <details>
        <summary className="cursor-pointer py-1">Identificadores de {origen ? "origen" : "destino"}</summary>
        <p>Pago · {origen ? r.pagoOrigen : r.pagoDestino}</p>
        <p>Movimiento · {origen ? r.movimiento : r.movimientoDuplicado}</p>
        <p>Costo · {origen ? r.costoOrigen : r.costoDestino}</p>
      </details>
    </div>
  );
}

export function CompararEmbarques({ resumen: r, pausada }: { resumen: ConsolidacionMcp; pausada: boolean }) {
  const evidencia = new URLSearchParams({ cuenta: r.cuenta, mes: r.fecha.slice(0, 7), linea: r.linea });
  return (
    <div className="lc-comparison space-y-3 [overflow-wrap:anywhere]">
      <SectionHeading as="h3" variant="subsection" description={r.empresa}>Consolidación de embarques</SectionHeading>
      <p>{r.tercero} · Factura del proveedor <strong>{r.folioProveedor}</strong></p>
      <p>House BL · {r.house} · Master BL · {r.master} · Contenedor · {r.contenedor}</p>
      <p className="text-muted-foreground">El cargo, los expedientes y las compras se abren en otra pestaña para conservar tu revisión.</p>
      <p>Soporte · {r.soporte} · <Link target="_blank" rel="noopener noreferrer" className={enlace} to={"/tesoreria/conciliacion?" + evidencia}>Ver cargo bancario</Link></p>
      <p>Motivo propuesto · {r.motivo}</p>
      <dl className="grid min-w-0 gap-3 sm:grid-cols-2">
        <Expediente resumen={r} origen />
        <Expediente resumen={r} origen={false} />
      </dl>
      <div className="space-y-2 rounded-md bg-muted p-3">
        <p className="font-medium">Efecto de la propuesta</p>
        <p>Ambos expedientes se reabren. Se cancela {r.expedienteOrigen} por duplicidad y se vuelve a cerrar {r.expedienteDestino}.
          La compra {r.folioOrigen} y su pago se asignan al destino con la fecha y el tipo de cambio originales.</p>
        <p>Se cancela {r.folioDestino} y se revierte su registro de pago. No se transfiere dinero ni se solicita un reembolso.</p>
        <p>Auxiliar de {r.banco} {r.ultimos && "•••• " + r.ultimos} · {monto(r.saldo, r.moneda)} → <strong>{monto(r.saldoFinal, r.moneda)}</strong></p>
        <p>Diferencia en el costo por tipo de cambio · {monto(r.diferenciaCostoMxn, "MXN")}</p>
        <p>El House BL pasa al destino. {r.houseReemplazo && "El House BL anterior se envía a la papelera. "}Se conservan ambos Master BL.</p>
        {r.cotizacionOrigen && <p>Se libera la cotización vinculada a {r.expedienteOrigen} · {r.cotizacionOrigen}</p>}
        <p>La conciliación bancaria se revisa por separado después de consolidar.</p>
        {pausada && <p>La integración con LibrePaq se mantiene pausada. Las actualizaciones pueden quedar en cola.</p>}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <p className="font-medium">Otros costos por retirar de {r.expedienteOrigen}</p>
          {!r.costosRetirar.length && <p>Sin costos adicionales.</p>}
          <ul>{r.costosRetirar.map(c => <li key={c.id}>{c.concepto} · {monto(c.importe, c.moneda)}</li>)}</ul>
          <p className="mt-2 font-medium">Ventas sin facturar por excluir de {r.expedienteOrigen}</p>
          {!r.ventasRetirar.length && <p>Sin ventas por excluir.</p>}
          <ul>{r.ventasRetirar.map(v => <li key={v.id}>{v.concepto} · {monto(v.importe, v.moneda)}</li>)}</ul>
        </div>
        <div>
          <p className="font-medium">Ventas que se conservan en {r.expedienteDestino}</p>
          <ul>{r.ventasDestino.map(v => <li key={v.folio}>{v.folio} · {monto(v.importe, v.moneda)}</li>)}</ul>
        </div>
      </div>
    </div>
  );
}

export function AcuseConsolidacion({ resumen: r, acuse: a }: {
  resumen: ConsolidacionMcp; acuse: NonNullable<DetalleMcp["acuse"]>;
}) {
  return (
    <div role="status" className="space-y-1 rounded-md bg-muted p-3 [overflow-wrap:anywhere]">
      <SectionHeading as="h3" variant="subsection">Consolidación {a.estado} en LibreCarga</SectionHeading>
      {a.estado === "registrada" && <p>{r.expedienteOrigen} cancelado por duplicidad. Se conserva {r.folioOrigen}
        {" "}y su pago de {monto(r.importe, r.moneda)} en <Link className={enlace} to={"/embarques/" + r.destino}>{r.expedienteDestino}</Link>.
        Se canceló {r.folioDestino} y se revirtió su registro de pago.</p>}
      <p>{formatFechaHora(a.fecha)} · {a.motivo}</p>
      <details>
        <summary className="cursor-pointer py-1">Datos del acuse</summary>
        <p>Acuse · {a.solicitud}</p>
        <p>Responsable · {a.responsable}</p>
        {a.estado === "registrada" && <p>Pago · {a.pago} · Movimiento · {a.movimiento}</p>}
      </details>
    </div>
  );
}
