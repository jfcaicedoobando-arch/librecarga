import { useState } from "react";
import { Button } from "@/components/ui/button";
import { formatCurrency, formatDate } from "@/lib/formatters";
import type { MovimientoBBVA } from "../domain/conciliacionTypes";
import { buscarPagosMultiples } from "../services/pagosMultiples";

export function PagosMultiples({ movimiento }: { movimiento: MovimientoBBVA }) {
  const [resultado, mostrar] = useState<Awaited<ReturnType<typeof buscarPagosMultiples>>>();
  const [buscando, cambiar] = useState(false);
  const pagos = resultado?.pagos;
  async function buscar() {
    cambiar(true);
    mostrar(undefined);
    try {
      mostrar(await buscarPagosMultiples(movimiento));
    } catch {
      mostrar({ aviso: "No se pudo completar la consulta. Vuelve a intentarlo." });
    } finally {
      cambiar(false);
    }
  }
  return (
    <div className="space-y-2 text-body-sm">
      <Button type="button" size="sm" variant="outline" className="w-full" disabled={buscando} onClick={buscar}>
        {buscando ? "Buscando pagos…" : "Buscar pagos múltiples"}
      </Button>
      <div aria-live="polite">
        {pagos?.[0] && <>
          <p className="font-medium">{pagos[0].contraparte} · {pagos.length} pagos · {pagos[0].moneda}</p>
          <ul>
            {pagos.map(p => <li key={p.pago_id} className="flex justify-between gap-2">
              <span>{formatDate(p.fecha)} · {p.factura || "Sin folio"}</span>
              <span className="tabular-nums">{formatCurrency(p.monto, p.moneda)}</span>
            </li>)}
          </ul>
        </>}
        {resultado && <p className="text-muted-foreground">{resultado.aviso}</p>}
      </div>
    </div>
  );
}
