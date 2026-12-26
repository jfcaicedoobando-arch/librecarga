import { Badge } from "@/components/ui/badge";
import { ModoIcon } from "@/components/shared/ModoIcon";
import { StatusBadge } from "@/components/shared/StatusBadge";
import type { EmbarqueMesSiguiente } from "@/features/dashboard/hooks";
import {
  formatCurrency,
  formatDate,
  getDestino,
  getOrigen,
  PLACEHOLDER_VACIO,
  toTitleCase,
} from "@/lib/formatters";

interface EmbarqueMesMobileCardProps {
  e: EmbarqueMesSiguiente;
  hideFinancials: boolean;
}

/**
 * Tarjeta móvil para la tabla de embarques del próximo mes en `/inicio`,
 * alineada con `ProfitMobileCard` para evitar scroll horizontal forzado.
 */
export function EmbarqueMesMobileCard({ e, hideFinancials }: EmbarqueMesMobileCardProps) {
  return (
    <div className="space-y-2 text-body-sm">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-mono font-semibold truncate">{e.expediente}</p>
          <p className="text-muted-foreground truncate">{toTitleCase(e.cliente_nombre)}</p>
        </div>
        <StatusBadge domain="embarque" status={e.estadoReal} />
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-label text-muted-foreground">
        <span className="inline-flex items-center gap-1">
          <ModoIcon modo={e.modo} size={13} />
          <span>{e.modo}</span>
        </span>
        <span className="truncate">{getOrigen(e)} → {getDestino(e)}</span>
        <span>ETA {e.eta ? formatDate(e.eta) : PLACEHOLDER_VACIO}</span>
      </div>

      {!hideFinancials && (
        <div className="flex items-center justify-between pt-1 border-t border-border/60">
          <span className={`font-semibold tabular-nums ${e.profitMXN >= 0 ? "text-success" : "text-destructive"}`}>
            {formatCurrency(e.profitMXN, "MXN")}
          </span>
          <Badge
            variant="secondary"
            className={`text-label ${
              e.facturado
                ? "bg-success/15 text-success border-success/30"
                : "bg-muted text-muted-foreground"
            }`}
          >
            {e.facturado ? "Facturado" : "Sin facturar"}
          </Badge>
        </div>
      )}
    </div>
  );
}
