/**
 * Helpers numéricos específicos del módulo P&L de embarques.
 * Extraído de `TabPnl.tsx` en v13.56.2 (auditoría — paso 5).
 */
import Decimal from "decimal.js";
import { formatCurrency } from "@/lib/formatters";
import { roundMoney } from "@/lib/financial/financialUtils";

/**
 * P2-7 — Política única de presentación: los KPI mostrados se redondean a
 * centavos ANTES de restarse, para que la utilidad mostrada sea exactamente
 * la resta de la venta y el costo mostrados (61,638.15 − 53,137.53 = 8,500.62).
 * Usa `roundMoney` (half-away-from-zero, igual que Postgres ROUND).
 * El SQL `a_mxn` conserva 4 decimales y NO se toca: esto es sólo pantalla.
 */
export const centavosPnl = (n: number): number => roundMoney(n ?? 0);


/** Formato MXN compacto para tarjetas/tablas de P&L. */
export const fmtPnl = (n: number): string => formatCurrency(n ?? 0, "MXN");


/** Porcentaje con 1 decimal (redondeo half-away-from-zero, alineado con formatPercent). */
export const pctPnl = (n: number): string => {
  const v = Number.isFinite(n) ? n : 0;
  return `${new Decimal(v).toDecimalPlaces(1, Decimal.ROUND_HALF_UP).toFixed(1)}%`;
};

/** Diferencia absoluta y porcentual entre real y presupuesto. */
export function deltaPnl(real: number, presup: number): { abs: number; pct: number } {
  const abs = (real ?? 0) - (presup ?? 0);
  const p = presup > 0 ? (abs / presup) * 100 : 0;
  return { abs, pct: p };
}
