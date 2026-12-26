/**
 * Helpers de formato compartidos por la tabla de reconciliación a 3 columnas.
 */
import type { ClasificacionVarianza } from "@/lib/domain/versionadoCotizacion";
import { formatCurrency, formatPercent } from "@/lib/formatters";

/** DRY: wrapper sobre `formatCurrency`. */
export const fmt = (n: number, moneda: string): string =>
  formatCurrency(n, moneda || "USD");

export const pct = (n: number): string => `${n >= 0 ? "+" : ""}${formatPercent(n, 1)}`;

/**
 * REC-01: un renglón sin factura de proveedor tiene Real = 0 por falta de
 * captura, no por un ahorro del 100%. En ese caso NO se muestra porcentaje.
 */
export const pctOPendiente = (n: number, pendiente: boolean): string =>
  pendiente ? "—" : pct(n);

/** VIS-CE-251-09: etiqueta legible del enum `ClasificacionVarianza` (el enum no cambia). */
export function etiquetaClasificacion(c: ClasificacionVarianza): string {
  switch (c) {
    case "critica":
      return "Crítica";
    case "alerta":
      return "Alerta";
    case "pendiente":
      return "Sin factura";
    default:
      return "Dentro del rango";
  }
}

export function colorPorClasificacion(c: ClasificacionVarianza): string {
  switch (c) {
    case "critica":
      return "bg-destructive/10 text-destructive";
    case "alerta":
      return "bg-warning/10 text-warning";
    case "pendiente":
      return "bg-muted text-muted-foreground";
    default:
      return "bg-muted text-muted-foreground";
  }
}
