import { formatNumber } from "@/lib/formatters";

/** El precio conserva la precisión de la captura. Sólo los importes de línea se redondean a centavos. */
export function formatoUnitario(valor: number, moneda?: string): string {
  const numero = formatNumber(valor, { minimumFractionDigits: 2, maximumFractionDigits: 12 });
  return moneda ? `${moneda} ${numero}` : numero;
}
