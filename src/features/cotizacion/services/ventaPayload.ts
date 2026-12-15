/** Paso 3 y finalización comparten importes/moneda/TC sin transformar renglones. */
import { tcValido } from "@/lib/financial/tcValido";
import { derivarSubtotalMoneda } from "./derivarSubtotalMoneda";
import { ReglaNegocioError } from "@/lib/errors/reglaNegocio";
import { mezclaParaEmbarque, type CostoCambio } from "../domain/mezclaMonedas";
export interface VentaCotizacionPayloadInput {
  costosInternos?: readonly CostoCambio[];
  conceptosVenta: Record<string, unknown>[];
  monedaFallback?: string | null;
  tipoCambioUsd?: number | null;
  /** El origen Pricing confirmado fija la moneda de cabecera. */
  conservarMoneda?: boolean;
  monedaTarifa?: string | null;
}
export function buildVentaCotizacionPayload({ conceptosVenta, costosInternos = [], monedaFallback, tipoCambioUsd, conservarMoneda = false, monedaTarifa: monedaTarifaIn }: VentaCotizacionPayloadInput): Record<string, unknown> {
  // Pricing confirmado: la moneda del vínculo manda (la base rechaza cambiarla).
  const monedaTarifa = conservarMoneda ? null : monedaTarifaIn;
  if (monedaTarifa === "MXN" && !tcValido(tipoCambioUsd)) {
    throw new ReglaNegocioError("Captura el tipo de cambio DOF de hoy en el paso 3 para la tarifa en MXN.");
  }
  const tarifaElegida = monedaTarifa === "USD" || monedaTarifa === "MXN";
  const { subtotal, moneda } = derivarSubtotalMoneda(conceptosVenta, tarifaElegida ? monedaTarifa : monedaFallback, tipoCambioUsd, tarifaElegida || conservarMoneda);
  const usd = (c: Record<string, unknown>) => String(c.moneda ?? "MXN").trim().toUpperCase() === "USD";
  if (!tcValido(tipoCambioUsd) && mezclaParaEmbarque(conceptosVenta.filter(usd), conceptosVenta.filter(c => !usd(c)), costosInternos)) {
    throw new ReglaNegocioError("Captura un tipo de cambio USD/MXN mayor que cero en el paso 3. Las ventas y los costos usan distintas monedas.");
  }
  const data: Record<string, unknown> = { conceptos_venta: conceptosVenta, subtotal, moneda };
  if (tipoCambioUsd !== undefined) data.tipo_cambio_usd = tcValido(tipoCambioUsd);
  return data;
}
