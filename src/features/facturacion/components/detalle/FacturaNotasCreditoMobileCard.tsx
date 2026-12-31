import { MoneyCell } from "@/components/shared/MoneyCell";
import { formatCurrency, formatDate } from "@/lib/formatters";
import { AccionesNotaCredito, EstadoNota, FolioNotaCredito, type PropsNotaCredito } from "./NotaCreditoCeldas";

export function FacturaNotasCreditoMobileCard(props: PropsNotaCredito) {
  const { row: n } = props;
  return (
    <div className="space-y-1.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="font-semibold text-body inline-flex items-center gap-1.5">
            <FolioNotaCredito row={n} />
          </div>
          <div className="text-body-sm text-muted-foreground">{formatDate(n.fecha_emision)}</div>
          <div className="text-label text-muted-foreground truncate">{n.motivo}</div>
          <EstadoNota estado={n.estado} />
        </div>
        <MoneyCell
          label="Monto"
          value={formatCurrency(Number(n.monto), n.moneda)}
          highlight
          className="shrink-0 max-w-[48%]"
        />
      </div>
      <AccionesNotaCredito {...props} movil />
    </div>
  );
}
