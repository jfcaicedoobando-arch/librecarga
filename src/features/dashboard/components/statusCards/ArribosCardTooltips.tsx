/**
 * Detalles de utilidad y cobertura de gastos para la tarjeta de arribos.
 */
import { Fragment } from "react";
import { Ship } from "lucide-react";
import { formatCurrency, formatPercent } from "@/lib/formatters";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import type { ArribosEsteMes } from "./ArribosCard";

export function ProfitTooltipContent({ data }: { data: ArribosEsteMes }) {
  const venta = data.ventaMXN;
  const costo = data.costoMXN;
  const profit = data.profitMXN;
  const margenPct = venta > 0 ? (profit / venta) * 100 : 0;
  const profitPositivo = profit >= 0;
  const profitColor = profitPositivo ? "text-success" : "text-destructive";
  const profitBg = profitPositivo ? "bg-success/10" : "bg-destructive/10";
  const total = Math.max(venta, costo + Math.max(profit, 0));
  const costoPct = total > 0 ? Math.min(100, (costo / total) * 100) : 0;
  const profitBarPct = total > 0
    ? Math.min(100 - costoPct, (Math.max(profit, 0) / total) * 100)
    : 0;
  const desglose = [
    { label: "USD", v: data.ventaMxnFromUsd, c: data.costoMxnFromUsd },
    { label: "EUR", v: data.ventaMxnFromEur, c: data.costoMxnFromEur },
    { label: "MXN", v: data.ventaMxnNative, c: data.costoMxnNative },
  ].filter((r) => r.v !== 0 || r.c !== 0);

  return (
    <div className="space-y-3">
      <div>
        <SectionHeading as="h3">Utilidad proyectada del mes</SectionHeading>
        <div className="text-body-sm text-muted-foreground mt-0.5">
          Homologado a MXN
        </div>
      </div>

      <div className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-body-sm">
        <span className="text-muted-foreground">Venta total</span>
        <span className="tabular-nums font-medium text-right">{formatCurrency(venta, "MXN")}</span>
        <span className="text-muted-foreground">Costo total</span>
        <span className="tabular-nums font-medium text-right">{formatCurrency(costo, "MXN")}</span>
      </div>

      <div className={`rounded-md px-2.5 py-2 ${profitBg}`}>
        <div className="grid grid-cols-[1fr_auto] gap-x-3 items-baseline">
          <span className="text-body-sm font-semibold">
            Utilidad
            <span className="ml-1.5 text-label font-normal text-muted-foreground tabular-nums">
              ({formatPercent(margenPct, 1)})
            </span>
          </span>
          <span className={`text-card-title font-bold tabular-nums text-right ${profitColor}`}>
            {formatCurrency(profit, "MXN")}
          </span>
        </div>
        <div className="mt-1.5 h-1.5 w-full rounded-full bg-muted overflow-hidden flex">
          <div className="h-full bg-warning" style={{ width: `${costoPct}%` }} />
          <div
            className={`h-full ${profitPositivo ? "bg-success" : "bg-destructive"}`}
            style={{ width: `${profitBarPct}%` }}
          />
        </div>
        <div className="mt-1 flex justify-between text-body-sm text-muted-foreground">
          <span>Costo</span>
          <span>{profitPositivo ? "Utilidad" : "Pérdida"}</span>
        </div>
      </div>

      {desglose.length > 0 && (
        <div className="border-t pt-2">
          <div className="text-body-sm text-muted-foreground mb-1">
            Desglose por moneda origen
          </div>
          <div className="grid grid-cols-[auto_1fr_1fr] gap-x-3 gap-y-0.5 text-label">
            <span className="text-body-sm text-muted-foreground">Origen</span>
            <span className="text-body-sm text-muted-foreground text-right">Venta MXN</span>
            <span className="text-body-sm text-muted-foreground text-right">Costo MXN</span>
            {desglose.map((r) => (
              <Fragment key={r.label}>
                <span className="font-medium">{r.label}</span>
                <span className="tabular-nums text-right">{formatCurrency(r.v, "MXN")}</span>
                <span className="tabular-nums text-right text-muted-foreground">{formatCurrency(r.c, "MXN")}</span>
              </Fragment>
            ))}
          </div>
        </div>
      )}

      <div className="text-label text-muted-foreground italic border-t pt-1.5">
        Usa los costos presupuestados de cada embarque (no las facturas reales de proveedor) y su TC guardado.
      </div>
    </div>
  );
}

interface CoberturaProps {
  profitMXN: number;
  gastos: number;
  faltante: number;
  sinGastos: boolean;
  perdida: boolean;
  pctReal: number;
}

export function CoberturaTooltipContent({
  profitMXN, gastos, faltante, sinGastos, perdida, pctReal,
}: CoberturaProps) {
  return (
    <div className="space-y-2">
      <SectionHeading as="h3">Cobertura proyectada de gastos fijos</SectionHeading>
      <div className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 text-body-sm">
        <span className="text-muted-foreground">Utilidad proyectada</span>
        <span className="tabular-nums font-medium text-right">{formatCurrency(profitMXN, "MXN")}</span>
        <span className="text-muted-foreground">Gastos fijos del mes</span>
        <span className="tabular-nums font-medium text-right">{formatCurrency(gastos, "MXN")}</span>
      </div>
      {sinGastos ? (
        <EmptyStateInline
          icon={Ship}
          message="Se necesita un importe de gastos fijos mayor a cero para calcular la cobertura."
          density="compact"
          className="border-t pt-1.5"
        />
      ) : perdida ? (
        <p className="text-label text-destructive border-t pt-1.5">
          Pérdida proyectada: aún no cubres nada de los gastos fijos.
        </p>
      ) : pctReal >= 100 ? (
        <p className="text-label text-success border-t pt-1.5">
          La utilidad proyectada alcanza para cubrir los gastos incluidos del mes.
        </p>
      ) : (
        <p className="text-label text-muted-foreground border-t pt-1.5">
          Faltan <span className="font-semibold text-foreground tabular-nums">{formatCurrency(faltante, "MXN")}</span> de utilidad para cubrir tus gastos fijos.
        </p>
      )}
      <p className="text-label text-muted-foreground italic">
        Gastos fijos = facturas (sin IVA) con categoría <strong>Indirecto de operación</strong> o <strong>Administración</strong> + comisiones del mes.
      </p>
    </div>
  );
}
