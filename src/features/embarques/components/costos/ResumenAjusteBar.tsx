/**
 * Resumen superior de la card "Costos directos": 3 tiles por moneda
 * (Cotizado / Facturado / Ajuste neto) con lenguaje narrativo.
 */
import { formatCurrency } from "@/lib/formatters";
import { Hint } from "@/components/shared/Hint";
import { cn } from "@/lib/utils";
import { describirAjusteNeto } from "./ajusteDescripcion";
import { TONE_TEXT } from "@/lib/ui/badgeTone";

interface TotalPorMoneda {
  moneda: string;
  cotizado: number;
  facturado: number;
  /** B-057: cotizado sólo de filas con factura ligada (base para % de ajuste). */
  cotizadoFacturable: number;
  /** P1-1: facturado sólo de filas comparables. */
  facturadoFacturable: number;
  /** B-057: filas todavía sin factura del proveedor. */
  sinFactura: number;
  /** P1-1: filas pendientes de tipo de cambio. */
  noComparables: number;
}

interface Props {
  totales: TotalPorMoneda[];
}

export function ResumenAjusteBar({ totales }: Props) {
  if (totales.length === 0) return null;
  return (
    <div className="space-y-2">
      {totales.map((t) => {
        // B-057: comparamos facturado vs. cotizadoFacturable (excluyendo filas
        // sin factura), así el % de Ahorro/Sobrecosto refleja sólo lo ya
        // devengado y no se distorsiona con costos por devengar.
        const d = describirAjusteNeto(t.cotizadoFacturable, t.facturadoFacturable, t.moneda);
        const excl = [
          t.sinFactura > 0 ? `${t.sinFactura} sin factura` : null,
          t.noComparables > 0 ? `${t.noComparables} pendiente${t.noComparables === 1 ? "" : "s"} de tipo de cambio` : null,
        ].filter(Boolean).join(", ");
        const detalle = excl ? `${d.detalle} (excluye ${excl})` : d.detalle;
        return (
          <div
            key={t.moneda}
            className="grid grid-cols-3 gap-2 rounded-md border bg-muted/20 p-2"
          >
            <Tile label={`Cotizado · ${t.moneda}`} value={formatCurrency(t.cotizado, t.moneda)} />
            <Tile label={`Facturado · ${t.moneda}`} value={formatCurrency(t.facturado, t.moneda)} />
            <Tile
              label="Ajuste neto"
              value={`${d.icono} ${d.titulo}`}
              valueClassName={cn("font-semibold", TONE_TEXT[d.tone])}
              title={detalle}
            />
          </div>
        );
      })}
    </div>
  );
}

function Tile({
  label, value, valueClassName, title,
}: { label: string; value: string; valueClassName?: string; title?: string }) {
  return (
    <Hint label={title}>
      <div className="min-w-0">
        <p className="text-overline text-muted-foreground truncate">{label}</p>
        <p className={cn("text-body tabular-nums truncate", valueClassName ?? "font-medium")}>{value}</p>
      </div>
    </Hint>
  );
}
