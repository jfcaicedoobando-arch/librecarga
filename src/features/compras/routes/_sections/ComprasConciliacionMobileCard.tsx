import { Badge } from "@/components/ui/badge";
import { MoneyCell } from "@/components/shared/MoneyCell";
import { formatCurrency } from "@/lib/formatters";
import type { EmbarqueConciliacion } from "@/features/compras/services/conciliacionEmbarques";
import { CONCILIACION_ESTADO_LABELS } from "./conciliacionColumns";

export function ComprasConciliacionMobileCard({ row }: { row: EmbarqueConciliacion }) {
  const meta = CONCILIACION_ESTADO_LABELS[row.estado_conciliacion];
  const Icon = meta.icon;
  const esNoComparable = row.pendientes_tc > 0 || row.estado_conciliacion === "ajuste";
  return (
    <div className="space-y-1.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="font-mono font-semibold text-body">{row.expediente}</div>
          <div className="text-body-sm text-muted-foreground truncate">{row.cliente_nombre ?? "—"}</div>
        </div>
        <Badge variant={meta.variant} className="gap-1 text-label shrink-0 whitespace-nowrap">
          <Icon className="size-3.5 shrink-0" /> {meta.label}
        </Badge>
      </div>
      <div className="grid grid-cols-3 gap-2 pt-1 border-t">
        <MoneyCell label="Presupuesto" value={formatCurrency(row.presupuestado, row.moneda)} />
        <MoneyCell
          label="Facturado"
          value={row.estado_conciliacion === "ajuste" ? "No aplica" : formatCurrency(row.facturado, row.moneda)}
        />
        <MoneyCell
          label="Pendiente"
          value={esNoComparable ? "N/D" : formatCurrency(row.pendiente, row.moneda)}
          highlight={!esNoComparable && row.pendiente > 0}
          className="text-right"
        />
      </div>
    </div>
  );
}
