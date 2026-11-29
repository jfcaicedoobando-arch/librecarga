/**
 * Barra de totales del wizard de cotización.
 *
 * Paso 2 presenta el presupuesto del costeo. Paso 3 lo combina con
 * conceptos cliente vigentes usando el mismo helper neto que el resumen.
 * Las dos monedas se presentan separadas, sin IVA ni conversión.
 *  - Verde  ≥15%
 *  - Ámbar  5-15%
 *  - Rojo   <5%
 */
import type { ConceptoVentaCotizacion } from "@/features/cotizacion/types";
import { resumirUtilidadCotizacion } from "@/features/cotizacion/domain/resumenUtilidadCotizacion";
import { formatPercent } from "@/lib/formatters";
import { TrendingUp, TrendingDown, Minus } from "lucide-react";
import { formatCurrency } from "@/lib/formatters/numbers";
import { tonoMargen, type TonoMargen } from "@/lib/ui/margen";
import type { TotalesPL } from "@/lib/financial/profitUtils";

interface Props {
  conceptosVenta?: ConceptoVentaCotizacion[];
  sinCostosRegistrados?: boolean;
  plUSD: TotalesPL;
  plMXN: TotalesPL;
}

const UMBRALES_BARRA = { GOOD: 15, WARN: 5 } as const;

const ESTILO_MARGEN: Record<Exclude<TonoMargen, "neutral">, { cls: string; icon: typeof TrendingUp }> = {
  success: { cls: "text-success bg-success/15 border-success/30", icon: TrendingUp },
  warning: { cls: "[color:hsl(var(--warning))] bg-warning/15 border-warning/30", icon: Minus },
  destructive: { cls: "text-destructive bg-destructive/15 border-destructive/30", icon: TrendingDown },
};

export function WizardTotalsBar({ plUSD: costoUSD, plMXN: costoMXN, conceptosVenta, sinCostosRegistrados }: Props) {
  const resumen = resumirUtilidadCotizacion(costoUSD, costoMXN, conceptosVenta, { sinCostosRegistrados });
  if (!resumen.ok) return <p role="status" className="text-body-sm text-muted-foreground">{resumen.mensaje}</p>;
  const { totalesUSD: plUSD, totalesMXN: plMXN } = resumen;
  const hayUSD = plUSD.totalVenta > 0 || (conceptosVenta !== undefined && (plUSD.totalCosto > 0 || resumen.tieneVentaUSD));
  const hayMXN = plMXN.totalVenta > 0 || (conceptosVenta !== undefined && (plMXN.totalCosto > 0 || resumen.tieneVentaMXN));

  return (
    <div
      role="status"
      aria-label="Totales de la cotización"
      className="border-b pb-2.5 mb-2 space-y-1.5"
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between text-body">
        <div className="grid grid-cols-1 xs:grid-cols-2 sm:flex sm:flex-wrap sm:items-center gap-x-6 gap-y-2">
          <Metric label="Costo" mxn={plMXN.totalCosto} usd={plUSD.totalCosto} />
          <Metric label="Venta (sin IVA)" mxn={plMXN.totalVenta} usd={plUSD.totalVenta} mostrarUSD={hayUSD} mostrarMXN={hayMXN} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {hayUSD && <Margen moneda="USD" pl={plUSD} />}
          {hayMXN && <Margen moneda="MXN" pl={plMXN} />}
          {!hayUSD && !hayMXN && (
            <span className="text-body-sm text-muted-foreground">Margen: n/a (sin venta capturada)</span>
          )}
        </div>
      </div>
      {conceptosVenta && resumen.usaCosteo && (
        <p className="text-body-sm text-muted-foreground">Sin conceptos de venta: se muestra la estimación del costeo.</p>
      )}
    </div>
  );
}

function Margen({ moneda, pl }: { moneda: "USD" | "MXN"; pl: TotalesPL }) {
  if (pl.totalVenta <= 0) {
    return (
      <div className="inline-flex flex-wrap items-center gap-x-2 gap-y-0.5 rounded-md border bg-muted/50 px-2.5 py-1 text-body-sm text-muted-foreground">
        <span className="font-medium text-foreground tabular-nums">Utilidad {moneda}: {formatCurrency(pl.profit, moneda)}</span>
        <span>Margen: no calculable (sin venta capturada)</span>
      </div>
    );
  }
  const tono = tonoMargen(pl.porcentaje, { umbrales: UMBRALES_BARRA, venta: pl.totalVenta });
  const { cls, icon: Icon } = ESTILO_MARGEN[tono === "neutral" ? "warning" : tono];
  return (
    <div className={`inline-flex items-center gap-2 rounded-md border px-2.5 py-1 font-semibold tabular-nums text-body-sm ${cls}`}>
      <Icon className="size-4 shrink-0" aria-hidden />
      <span>
        Margen {moneda}: {formatCurrency(pl.profit, moneda)}
      </span>
      <span className="rounded px-1.5 py-0.5 bg-background/70 font-bold">
        {formatPercent(pl.porcentaje)}
      </span>
    </div>
  );
}

function Metric({ label, mxn, usd, mostrarUSD, mostrarMXN }: {
  label: string;
  mxn: number;
  usd: number;
  mostrarUSD?: boolean;
  mostrarMXN?: boolean;
}) {
  const hayMXN = mostrarMXN || mxn > 0;
  const hayUSD = mostrarUSD || usd > 0;

  return (
    <div className="flex flex-col gap-0.5 leading-tight">
      <span className="text-overline">{label}</span>
      <div className="flex flex-wrap items-center gap-1.5">
        {hayUSD && (
          <span className="rounded bg-muted/60 px-1.5 py-0.5 text-body-sm font-semibold text-foreground tabular-nums">
            {formatCurrency(usd, "USD")}
          </span>
        )}
        {hayMXN && (
          <span className="rounded bg-muted/60 px-1.5 py-0.5 text-body-sm font-semibold text-foreground tabular-nums">
            {formatCurrency(mxn, "MXN")}
          </span>
        )}
        {!hayMXN && !hayUSD && (
          <span className="font-medium text-muted-foreground tabular-nums">{formatCurrency(0, "MXN")}</span>
        )}
      </div>
    </div>
  );
}
