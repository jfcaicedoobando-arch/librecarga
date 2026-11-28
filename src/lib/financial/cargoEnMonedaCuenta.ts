import Decimal from "decimal.js";

/** Valúa el cargo en la moneda del banco usando el tipo de cambio guardado del pago. */
export function cargoEnMonedaCuenta(
  monto: number,
  monedaPago: string,
  monedaCuenta: string | null,
  tipoCambioUsd: number | null,
): number | null {
  if (!Number.isFinite(monto) || !monedaCuenta?.trim()) return null;
  if (monedaCuenta === monedaPago) return monto;
  if (tipoCambioUsd === null || !Number.isFinite(tipoCambioUsd) || tipoCambioUsd <= 0) return null;
  let convertido: number;
  if (monedaPago === "USD" && monedaCuenta === "MXN") {
    convertido = new Decimal(monto).times(tipoCambioUsd).toDecimalPlaces(4, Decimal.ROUND_HALF_UP).toNumber();
  } else if (monedaPago === "MXN" && monedaCuenta === "USD") {
    convertido = new Decimal(monto).dividedBy(tipoCambioUsd).toDecimalPlaces(4, Decimal.ROUND_HALF_UP).toNumber();
  } else {
    return null;
  }
  return Number.isFinite(convertido) ? convertido : null;
}
