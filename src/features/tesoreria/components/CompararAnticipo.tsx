import { formatDate } from "@/lib/formatters";
import { formatoImporteRevision } from "../domain/import/importesRevision";
import type { VistaAnticipo } from "../services/anticipoHistorico";

export function CompararAnticipo({ r }: { r: VistaAnticipo }) {
  const monto = (n: number) => formatoImporteRevision(n, r.moneda);
  return (
    <div className="lc-comparison min-w-0 space-y-2 [overflow-wrap:anywhere]">
      <p className="font-medium">{r.tercero} · {r.expediente}</p>
      <p>Anticipo del {formatDate(r.fecha)} por <strong>{monto(r.importe)}</strong>
        {r.moneda === "USD" && <> a {r.tipoCambio} MXN por USD</>}.</p>
      <p>{r.vinculo ? "Se conservarán el anticipo y su vínculo bancario."
        : r.anticipo ? "Se vinculará el anticipo existente con este cargo."
        : "Se registrará el anticipo histórico y se vinculará a este cargo."} El reparto se aplica completo.</p>
      <p>Saldo del auxiliar · {monto(r.saldo)} → <strong>{monto(r.saldoFinal)}</strong></p>
      <ul className="divide-y">
        {r.aplicaciones.map(p => (
          <li className="py-2" key={p.factura}>
            <p className="font-medium">{p.folio} {p.documento && <>· {p.documento}</>}</p>
            <p>Emisión {formatDate(p.emision)} · Aplicación {formatDate(p.fechaAplicacion)} por {monto(p.importe)}</p>
            <p>Saldo de compra · {monto(p.saldo)} → <strong>{monto(p.saldoFinal)}</strong></p>
          </li>
        ))}
      </ul>
      <p><strong>Soporte</strong> · {r.soporte}</p>
      <p><strong>Motivo</strong> · {r.motivo}</p>
      <p>Si se cumplen los requisitos, el embarque puede cerrarse automáticamente al liquidarse.</p>
    </div>
  );
}
