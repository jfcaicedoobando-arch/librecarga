/**
 * 13.823.281 — Detección de cotización mixta (conceptos con importe en USD y en MXN).
 *
 * Pricing también requiere TC si una única bolsa difiere de su cabecera fija.
 * No convierte importes ni toca el IVA.
 */
import { importeVentaSinIva } from "./importeVentaSinIva";

export interface ConceptoConTotal {
  cantidad?: number | null;
  precio_unitario?: number | null;
  subtotal?: number | null;
  total?: number | null;
}

export function monedaObjetivoCotizacion(tarifaId: string | null | undefined, monedaTarifa: string | null | undefined, solicitudId: string | null | undefined, monedaCrm: string | null | undefined): string | null {
  // Pricing confirmado fija la moneda del vínculo aunque la tarifa sea otra.
  if (solicitudId) return monedaCrm ?? null;
  if (tarifaId && (monedaTarifa === "USD" || monedaTarifa === "MXN")) return monedaTarifa;
  return null;
}

export interface CostoCambio {
  moneda?: string | null;
  costo_total?: number | null;
  costo_unitario?: number | null;
  cantidad?: number | null;
  deleted_at?: string | null;
}

export function mezclaParaEmbarque(usd: readonly ConceptoConTotal[], mxn: readonly ConceptoConTotal[], costos: readonly CostoCambio[]) {
  const monedas = new Set<string>();
  const efectivo = (c: ConceptoConTotal) => Boolean(Number(c.total) || Number(c.cantidad) * Number(c.precio_unitario));
  if (usd.some(efectivo)) monedas.add("USD");
  if (mxn.some(efectivo)) monedas.add("MXN");
  for (const c of costos) {
    if (!c.deleted_at && (Number(c.costo_total) || Number(c.costo_unitario) * Number(c.cantidad))) {
      monedas.add((c.moneda ?? "MXN").trim().toUpperCase());
    }
  }
  return monedas.size > 1;
}

function sumaPositiva(conceptos: ReadonlyArray<ConceptoConTotal>): number {
  return conceptos.reduce((s, c) => s + (Number(c?.total) || 0), 0);
}

export function hayMezclaDeMonedas(
  conceptosUSD: ReadonlyArray<ConceptoConTotal>,
  conceptosMXN: ReadonlyArray<ConceptoConTotal>,
): boolean {
  return sumaPositiva(conceptosUSD) > 0 && sumaPositiva(conceptosMXN) > 0;
}


/** El encabezado Pricing queda fijo aunque haya una sola divisa de venta. */
export function requiereTipoCambioCotizacion(
  conceptosUSD: ReadonlyArray<ConceptoConTotal>,
  conceptosMXN: ReadonlyArray<ConceptoConTotal>,
  monedaCanonica?: string | null,
  monedaTarifa?: string | null,
  costos: readonly CostoCambio[] = [],
): boolean {
  if (mezclaParaEmbarque(conceptosUSD, conceptosMXN, costos)) return true;
  if (monedaTarifa === "MXN") return true;
  if (monedaTarifa === "USD") return conceptosMXN.some((c) => importeVentaSinIva(c) > 0);
  if (monedaCanonica === "MXN") return conceptosUSD.some((c) => importeVentaSinIva(c) > 0);
  if (monedaCanonica === "USD") return conceptosMXN.some((c) => importeVentaSinIva(c) > 0);
  return hayMezclaDeMonedas(conceptosUSD, conceptosMXN);
}
