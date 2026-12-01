import { MoneyCell } from "@/components/shared/MoneyCell";
import { formatCurrency, formatDate } from "@/lib/formatters";
import { AJUSTE_NO_MONETARIO } from "@/features/compras/ajustePagoCopy";
import type { PagoProveedorRow } from "@/features/compras/services/pagosGlobal";

export function ComprasPagoMobileCard({ row }: { row: PagoProveedorRow }) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="font-semibold text-body truncate">{row.proveedor_nombre ?? "—"}</div>
          <div className="text-body-sm text-muted-foreground">
            {formatDate(row.fecha_pago)} · {row.es_ajuste ? AJUSTE_NO_MONETARIO : row.metodo_pago}
          </div>
        </div>
        <MoneyCell
          label="Monto"
          value={formatCurrency(row.monto, row.moneda)}
          highlight
          className="shrink-0 text-right"
        />
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-label text-muted-foreground">
        <span>Folio: {row.factura_folio_interno ?? "—"}</span>
        {row.factura_folio_proveedor && <span>Prov: {row.factura_folio_proveedor}</span>}
        {row.referencia && <span className="font-mono">Ref: {row.referencia}</span>}
      </div>
    </div>
  );
}
