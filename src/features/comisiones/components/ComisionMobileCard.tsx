import { Badge } from "@/components/ui/badge";
import { MoneyCell } from "@/components/shared/MoneyCell";
import { formatCurrency, formatDate, formatPercent, toTitleCase } from "@/lib/formatters";
import { comisionSinEmbarque } from "../domain/cobroSinEmbarque";
import type { ComisionDevengada } from "@/features/comisiones/services";

export function ComisionMobileCard({ row }: { row: ComisionDevengada }) {
  const sinEmbarque = comisionSinEmbarque(row);
  return (
    <div className="space-y-1.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="font-semibold text-body truncate">
            {row.cliente_nombre ? toTitleCase(row.cliente_nombre) : "—"}
          </div>
          <div className="text-body-sm text-muted-foreground font-mono">
            {row.factura_numero ?? "—"} · {row.expediente?.trim() || "—"}
          </div>
          <div className="text-label text-muted-foreground">
            {row.vendedora_nombre ?? "—"} · {row.created_at ? formatDate(row.created_at.slice(0, 10)) : "—"}
          </div>
        </div>
        <Badge variant="outline" size="sm" className="shrink-0">{sinEmbarque ? "Sin calcular" : row.estado}</Badge>
      </div>
      <div className="flex items-end justify-between gap-2 pt-1 border-t">
        <MoneyCell
          label="Cobrado"
          value={row.monto_cobrado_mxn === null ? "No calculado" : formatCurrency(row.monto_cobrado_mxn, "MXN")}
        />
        <MoneyCell
          label={sinEmbarque ? "Comisión" : `Comisión (${formatPercent(row.porcentaje_aplicado)})`}
          value={sinEmbarque ? "No calculada" : formatCurrency(row.comision_mxn, "MXN")}
          highlight={!sinEmbarque}
          className="text-right"
        />
      </div>
    </div>
  );
}
