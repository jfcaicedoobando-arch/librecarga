/**
 * Helper puro para describir un ajuste cotizado→facturado con lenguaje humano.
 * Fuente única de verdad usada por `AjusteChip`, `ResumenAjusteBar` y el header
 * de `GrupoCostosProveedor` para que las 3 superficies hablen igual.
 */
import type { ChipTone } from "@/lib/ui/badgeTone";
import { formatCurrency, formatPercent } from "@/lib/formatters";

export type AjusteKind = "sin_factura" | "sin_ajuste" | "pendiente_facturar" | "sobrecosto" | "no_comparable";

export interface AjusteDescripcion {
  kind: AjusteKind;
  tone: ChipTone;
  /** Símbolo direccional listo para renderizar (▼ ▲ =). */
  icono: "▼" | "▲" | "=" | "•";
  /** Frase corta: "Pendiente de facturar 36.80", "Sin ajuste", "Sin factura". */
  titulo: string;
  /** Explicación completa, apta para tooltip. */
  detalle: string;
  /** Magnitud absoluta del ajuste. */
  monto: number;
  /** Porcentaje absoluto (0 si cotizado=0). */
  pct: number;
}

export function describirAjuste(
  cotizado: number,
  facturado: number,
  moneda: string,
  opts: { tieneFactura: boolean; pendienteTc?: boolean },
): AjusteDescripcion {
  if (opts.pendienteTc) {
    return {
      kind: "no_comparable", tone: "warning", icono: "•",
      titulo: "Pendiente de tipo de cambio",
      detalle: "Hay facturas en otra moneda sin tipo de cambio; el ajuste se calculará al capturarlo.",
      monto: 0, pct: 0,
    };
  }
  if (!opts.tieneFactura) {
    return {
      kind: "sin_factura", tone: "neutral", icono: "•",
      titulo: "Sin factura",
      detalle: "El proveedor aún no factura este concepto.",
      monto: 0, pct: 0,
    };
  }
  const dif = facturado - cotizado;
  const abs = Math.abs(dif);
  const pct = cotizado > 0 ? (abs / cotizado) * 100 : 0;
  const importe = formatCurrency(abs, moneda);

  if (abs < 0.01) {
    return {
      kind: "sin_ajuste", tone: "neutral", icono: "=",
      titulo: "Sin ajuste",
      detalle: `El proveedor facturó exactamente lo cotizado (${formatCurrency(cotizado, moneda)}).`,
      monto: 0, pct: 0,
    };
  }
  if (dif < 0) {
    return {
      kind: "pendiente_facturar", tone: "warning", icono: "•",
      titulo: `Pendiente de facturar ${importe}`,
      detalle: `Quedan ${importe} del costo comprometido por facturar. Una parcialidad no es un ahorro; sólo un ajuste explícito puede reducir el presupuesto.`,
      monto: abs, pct,
    };
  }
  return {
    kind: "sobrecosto", tone: "destructive", icono: "▲",
    titulo: `Sobrecosto ${importe} · ${formatPercent(pct, 0)}`,
    detalle: `El proveedor facturó ${importe} más de lo cotizado (+${formatPercent(pct, 1)}).`,
    monto: abs, pct,
  };
}

/** Ajuste neto agregado para un conjunto de filas de una misma moneda. */
export function describirAjusteNeto(
  cotizado: number,
  facturado: number,
  moneda: string,
): AjusteDescripcion {
  // P1-1: `facturado` debe venir sólo de filas comparables (sin vínculos excluidos).
  // B-057 (v13.320.40): sin factura del proveedor NO es "pendiente_facturar" — es costo por
  // devengar. Sólo hay ajuste real cuando el proveedor ya facturó (facturado > 0).
  return describirAjuste(cotizado, facturado, moneda, { tieneFactura: facturado > 0 });
}
