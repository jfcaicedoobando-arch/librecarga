import { SectionHeading } from "@/components/shared/SectionHeading";
import { formatDate, formatFechaHora } from "@/lib/formatters";
import { formatoImporteRevision } from "../domain/import/importesRevision";
import type { ResultadoRep, ResumenRep } from "../services/repAgrupado";

const mxn = (importe: number) => formatoImporteRevision(importe, "MXN");

const estados = {
  previsualizado: "Vista previa · Aún sin timbrar",
  reservado: "Emisión pendiente de confirmar",
  emitido: "Emisión registrada · UUID y aplicación por confirmar",
  aplicado: "REP emitido y abono aplicado",
};

export function DetalleRepAgrupado({ resultado: r }: { resultado: Exclude<ResultadoRep, { estado: "disponible" }> }) {
  const { resumen } = r;
  const aplicado = r.estado === "aplicado";
  return (
    <div className="space-y-3 text-body-sm [overflow-wrap:anywhere]">
      <div className="space-y-1" role="status">
        <p className="text-subsection">{estados[r.estado]}</p>
        {r.estado === "previsualizado" && (
          <p className="tabular-nums">Hora del abono · {r.horaPago ?? "12:00:00 (hora desconocida)"} · Centro de México</p>
        )}
        {"rep" in r && <p>REP {r.folio} · UUID {r.rep}</p>}
        {aplicado && <>
          <p>Verificado el {formatFechaHora(r.verificado)} (hora de México).</p>
          <p>El abono ya cubrió estas facturas. Evita registrar otro cobro. La conciliación del estado de cuenta es independiente.</p>
        </>}
        {(r.estado === "reservado" || r.estado === "emitido") && (
          <p>Consulta de nuevo para recuperar el resultado y completar la aplicación. Evita repetir el timbrado.</p>
        )}
      </div>
      <p>Emisor {resumen.emisor} · Receptor {resumen.receptor}</p>
      <p className="text-muted-foreground">{resumen.facturas.length} facturas · Primera parcialidad por factura</p>
      {resumen.facturas.map(f => (
        <DetalleFactura key={f.uuid} factura={f} notas={resumen.notas.filter(n => n.factura === f.uuid)} aplicado={aplicado} />
      ))}
      <div className="flex flex-wrap justify-between gap-2 font-semibold tabular-nums">
        <span>{aplicado ? "Total aplicado" : "Total por aplicar"}</span><span>{mxn(resumen.importe)}</span>
      </div>
    </div>
  );
}

function DetalleFactura({ factura: f, notas, aplicado }: {
  factura: ResumenRep["facturas"][number]; notas: ResumenRep["notas"]; aplicado: boolean;
}) {
  return (
    <section className="space-y-2 rounded-md border p-3">
      <SectionHeading as="h3" variant="subsection">Factura {f.folio} · {formatDate(f.fecha)}</SectionHeading>
      <p className="text-muted-foreground">UUID {f.uuid}</p>
      <dl className="grid grid-cols-[1fr_auto] gap-x-2 gap-y-1 tabular-nums">
        <dt>Importe original</dt><dd className="text-right">{mxn(f.original)}</dd>
        {notas.length > 0 && <><dt>Nota de crédito</dt><dd className="text-right">−{mxn(f.credito)}</dd></>}
        <dt>Saldo anterior</dt><dd className="text-right">{mxn(f.aplicado + f.saldo)}</dd>
        <dt>{aplicado ? "Aplicado" : "Por aplicar"}</dt><dd className="text-right font-medium">{mxn(f.aplicado)}</dd>
        <dt>{aplicado ? "Saldo final" : "Saldo esperado"}</dt><dd className="text-right">{mxn(f.saldo)}</dd>
      </dl>
      <p className="text-muted-foreground">Base {mxn(f.base)} · IVA {mxn(f.iva)}</p>
      {notas.map(n => <p key={n.uuid} className="text-muted-foreground">Nota del {formatDate(n.fecha)} · UUID {n.uuid}</p>)}
    </section>
  );
}
