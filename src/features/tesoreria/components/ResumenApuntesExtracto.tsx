import { formatDate } from "@/lib/formatters";
import type { VistaApuntes } from "../domain/apuntesExtracto";
import { formatoImporteRevision as monto } from "../domain/import/importesRevision";

export function ResumenApuntesExtracto({ vista }: { vista: VistaApuntes }) {
  const { moneda } = vista;
  return (
    <div className="space-y-2 break-words">
      <ul className="divide-y rounded-md border">
        {vista.partidas.map(p => (
          <li key={p.linea} className="space-y-1 p-3">
            <p>{formatDate(p.fecha)} · {p.importe < 0 ? "Cargo" : "Abono"} · <strong>{monto(Math.abs(p.importe), moneda)}</strong></p>
            {(p.concepto || p.referencia) && <p>{[p.referencia, p.concepto].filter(Boolean).join(" · ")}</p>}
            <p>{p.naturaleza} · {p.aplicacion ? "Ya vinculado" : p.movimiento ? "Apunte existente" : "Apunte por crear"}</p>
            <p>Pendiente de vincular · {monto(p.pendiente, moneda)}</p>
          </li>
        ))}
      </ul>
      <p>Saldo del auxiliar · {monto(vista.saldo, moneda)} → {monto(vista.saldoFinal, moneda)}</p>
      {vista.partidas.length === 2 && <p>Neto de las dos líneas · {monto(vista.neto, moneda)}</p>}
    </div>
  );
}
