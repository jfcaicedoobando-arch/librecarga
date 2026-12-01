import { formatDate } from "@/lib/formatters";
import { NotaCreditoImporte } from "@/components/shared/NotaCreditoImporte";
import type { NotaCreditoRow } from "@/features/compras/services/notasCreditoGlobal";
import { EstadoNCBadge } from "./notasCreditoColumns";

export function ComprasNotaCreditoMobileCard({ row }: { row: NotaCreditoRow }) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="font-semibold text-body truncate">{row.proveedor_nombre ?? "—"}</div>
          <div className="text-body-sm text-muted-foreground">
            {formatDate(row.fecha)} · <span className="font-mono">{row.folio_nc ?? "—"}</span>
          </div>
        </div>
        <EstadoNCBadge estado={row.estado} />
      </div>
      <div className="flex items-end justify-between gap-2 pt-1 border-t">
        <div className="min-w-0 text-label text-muted-foreground space-y-0.5">
          <div className="truncate">Factura: {row.factura_folio_interno ?? "—"}</div>
          {row.motivo && <div className="truncate">{row.motivo}</div>}
        </div>
        <div className="shrink-0 text-right">
          <NotaCreditoImporte
            nota={row}
            factura={row.factura_moneda ? {
              moneda: row.factura_moneda, tipo_cambio_usd: row.factura_tipo_cambio,
            } : null}
            estado={row.estado}
          />
        </div>
      </div>
    </div>
  );
}
