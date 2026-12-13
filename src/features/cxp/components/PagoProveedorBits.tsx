/**
 * Subcomponentes pequeños del DialogRegistrarPagoProveedor.
 * v13.303.95 · Rediseño alineado al design language del detalle CxP:
 * chip-folio inline + dot de estado + KPI grid con énfasis en Saldo.
 */
import { facturaProveedorConSaldo } from "@/features/cxp/services/estadoFacturaProveedor";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { formatCurrency, formatTipoCambio } from "@/lib/formatters";
import type { FacturaCxP } from "@/features/cxp/services";
import { Kpi } from "./DialogDetallePagosProveedor.parts";
import { EstadoAprobacionDot } from "./EstadoAprobacionDot";
import type { Moneda } from "./PagoProveedorFormBody.types";

export function PagoFacturaHeaderInfo({ factura }: { factura: FacturaCxP }) {
  const conSaldo = facturaProveedorConSaldo(factura);
  const vencida = factura.dias_vencido > 0;
  return (
    <div className="space-y-2.5 short:space-y-2 -mt-1">
      <div className="flex items-center gap-3 flex-wrap">
        <span className="px-2 py-0.5 rounded bg-muted text-muted-foreground text-body-sm font-mono font-semibold uppercase tracking-wider border">
          {factura.folio_interno}
        </span>
        <span className="text-body-sm text-muted-foreground truncate">
          Folio prov. <span className="font-mono">{factura.folio_proveedor}</span> · {factura.proveedor_nombre}
        </span>
      </div>
      <div className="flex items-center gap-3 flex-wrap px-3 py-2 short:py-1.5 rounded-md bg-accent/5 border">
        <EstadoAprobacionDot estado={factura.estado_aprobacion} cancelada={factura.estado === "Cancelada"} />
        {vencida && (
          <>
            <span className="h-4 w-px bg-border" aria-hidden />
            <span className="text-body-sm font-semibold text-destructive uppercase tracking-wide">
              Vencida · {factura.dias_vencido} d
            </span>
          </>
        )}
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 short:gap-2">
        <Kpi label="Total" value={formatCurrency(factura.total, factura.moneda)} />
        <Kpi label="Pagado" value={formatCurrency(factura.pagado, factura.moneda)} tone="success" />
        <Kpi
          label="Saldo pendiente"
          value={formatCurrency(factura.saldo, factura.moneda)}
          tone={conSaldo ? "warn" : "default"}
          emphasis={conSaldo}
        />
        <Kpi
          label="Moneda"
          value={factura.moneda}
          hint={
            factura.tipo_cambio_usd > 0 && factura.moneda !== "MXN"
              ? `TC ${formatTipoCambio(factura.tipo_cambio_usd)}`
              : undefined
          }
        />
      </div>
    </div>
  );
}


export function PagoSaldoRestante({
  factura, saldoRestante, excede,
}: { factura: FacturaCxP | null; saldoRestante: number; excede: boolean }) {
  return (
    <>
      <div className="rounded-lg border bg-muted/40 px-4 py-3 flex items-center justify-between">
        <span className="text-body font-medium text-muted-foreground">Saldo restante tras el pago</span>
        <span className={cn(
          "text-kpi tabular-nums",
          excede ? "text-destructive" : saldoRestante === 0 ? "text-success" : "text-foreground",
        )}>
          {factura ? formatCurrency(saldoRestante, factura.moneda) : "—"}
        </span>
      </div>
      {excede && <p className="text-body-sm text-destructive">El monto excede el saldo pendiente.</p>}
    </>
  );
}

/** Campo numérico para capturar el monto del pago en la moneda seleccionada. */
export function CampoMontoPago({ monto, moneda, onChange, error, autoFocus = false }: {
  monto: string;
  moneda: Moneda;
  onChange: (value: string) => void;
  error: string | null;
  autoFocus?: boolean;
}) {
  return (
    <div className="space-y-1">
      <Label htmlFor="pago-prov-monto">Monto ({moneda})</Label>
      <div className="relative">
        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-label font-medium text-muted-foreground">
          {moneda}
        </span>
        <Input
          id="pago-prov-monto"
          name="monto"
          type="number"
          step="0.01"
          inputMode="decimal"
          placeholder="0.00"
          autoFocus={autoFocus}
          className="pl-12 text-right tabular-nums"
          aria-invalid={Boolean(error) || undefined}
          aria-describedby={error ? "pago-prov-monto-error" : undefined}
          value={monto}
          onChange={(e) => onChange(e.target.value)}
        />
      </div>
      {error && <p id="pago-prov-monto-error" className="text-body-sm text-destructive">{error}</p>}
    </div>
  );
}
