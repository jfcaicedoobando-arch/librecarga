import { useState } from "react";
import { ConfirmActionDialog } from "@/components/shared/dialogs/ConfirmActionDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatCurrency, formatDate, formatNumber } from "@/lib/formatters";
import type { Candidato, MovimientoBBVA } from "../domain/conciliacionTypes";
import { evidenciaConciliacion } from "../domain/evidenciaConciliacion";

interface Props {
  movimiento?: MovimientoBBVA;
  pago: Candidato;
  ocupado: boolean;
  conciliar: (tipo: Candidato["tipo"], id: string) => void;
}

function requiereRevision(evidencia: ReturnType<typeof evidenciaConciliacion> | undefined, pago: Candidato) {
  if (!evidencia) return false;
  return !evidencia.nombre || pago.delta_monto !== 0 ||
    evidencia.referencia === "Referencia distinta" || evidencia.referencia === "Sin referencia comprobable";
}

function Comparacion({ movimiento, pago }: { movimiento: MovimientoBBVA; pago: Candidato }) {
  return (
    <div className="space-y-3 text-body-sm [overflow-wrap:anywhere]">
      <div>
        <strong>Movimiento bancario · {formatDate(movimiento.fecha)}</strong>
        <p>{movimiento.concepto}</p>
        <p>Referencia del banco · {movimiento.referencia || "Sin referencia"}</p>
        <p>{formatCurrency(movimiento.cargo || movimiento.abono, pago.moneda)}</p>
      </div>
      <div>
        <strong>{pago.contraparte} · {pago.factura || "Sin folio"}</strong>
        <p>Referencia del pago · {pago.referencia || "Sin referencia"}</p>
        <p>{formatDate(pago.fecha)} · {formatCurrency(pago.monto, pago.moneda)}</p>
      </div>
    </div>
  );
}

export function CandidatoConciliacion({ movimiento, pago, ocupado, conciliar }: Props) {
  const [abierto, revisar] = useState(false);
  const evidencia = movimiento && evidenciaConciliacion(movimiento, pago);
  const dudoso = requiereRevision(evidencia, pago);
  const accion = dudoso ? "Revisar" : "Conciliar";
  const aplicar = () => {
    revisar(false);
    conciliar(pago.tipo, pago.pago_id);
  };
  return (
    <li className="space-y-1 rounded border p-2 text-body-sm [overflow-wrap:anywhere]">
      <div className="flex flex-wrap justify-between gap-1">
        <span className="font-medium">{pago.contraparte}</span>
        <Badge variant="outline" className="text-label">{pago.tipo.toUpperCase()}</Badge>
      </div>
      <p className="text-muted-foreground">{formatDate(pago.fecha)} · Ref {pago.referencia || "—"}</p>
      {evidencia && <p className={dudoso ? "border-l-2 border-warning bg-warning/10 p-2 font-medium" : ""}>
        {evidencia.referencia} · {evidencia.nombre ? "Tercero en concepto" : "Tercero sin confirmar"} · {pago.moneda}
        {pago.factura && " · " + pago.factura}
      </p>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium tabular-nums">{formatCurrency(pago.monto, pago.moneda)}</span>
        <Button size="sm" variant={dudoso ? "outline" : "default"} disabled={ocupado}
          aria-label={`${accion} ${pago.factura || pago.contraparte}`}
          onClick={dudoso ? () => revisar(true) : aplicar}>{accion}</Button>
      </div>
      <div className="text-label tabular-nums text-muted-foreground">
        Δ monto {formatNumber(pago.delta_monto, { decimals: 2 })} · Δ días {pago.delta_dias}
      </div>
      {dudoso && movimiento && <ConfirmActionDialog open={abierto} onOpenChange={revisar}
        title="Revisar asociación" description="Comprueba los datos que no coinciden antes de vincular el pago."
        confirmLabel="Confirmar conciliación" cancelLabel="Volver" confirmDisabled={ocupado} onConfirm={aplicar}>
        <Comparacion movimiento={movimiento} pago={pago} />
      </ConfirmActionDialog>}
    </li>
  );
}
