/**
 * Helpers para totalizar listas de conceptos en una moneda objetivo.
 * La conversión se delega al canon único (`@/lib/financial/convertir`) y la
 * acumulación a currency.js, para evitar errores de punto flotante.
 * Sin React, sin formato.
 *
 * `sumarEnMoneda` es la API estricta: detecta filas cuya `moneda` no coincide
 * con el `target` del bucket padre y SIEMPRE las convierte vía FX (nunca suma
 * nativamente valores heterogéneos). Lanza si falta TC con filas mixtas.
 *
 * FIX C6: ya no se usan `convertirAMXN`/`convertirAUSD` (tenían TC=1 por
 * omisión); el factor sale de `factorEntreMonedas` y un TC no confiable
 * produce un error explícito en vez de una suma silenciosa 1:1.
 */

import { factorEntreMonedas } from "@/lib/financial/convertir";
import { multiplyMoney, roundMoney, type Moneda } from "@/lib/financial/financialUtils";

interface MontoEnMoneda {
  monto: number;
  moneda: string;
}

export interface FilaMixta {
  index: number;
  moneda: string;
}

export interface SumaMonedaResult {
  /** Total acumulado expresado en `target`, con precisión 2. */
  total: number;
  /** Filas cuya moneda ≠ target (se les aplicó FX). */
  filasMixtas: FilaMixta[];
  /** true si todas las filas eran de la moneda target. */
  homogenea: boolean;
}

const MONEDAS_VALIDAS: ReadonlyArray<Moneda> = ['USD', 'MXN', 'EUR'];

function esMoneda(m: string): m is Moneda {
  return (MONEDAS_VALIDAS as readonly string[]).includes(m);
}

/**
 * Devuelve los índices de filas cuya moneda no coincide con `target`.
 * Útil para marcar visualmente celdas en la UI sin recalcular totales.
 */
export function detectarFilasMixtas(
  items: ReadonlyArray<{ moneda: string }>,
  target: Moneda,
): FilaMixta[] {
  const out: FilaMixta[] = [];
  for (let i = 0; i < items.length; i++) {
    const m = items[i].moneda;
    if (m !== target) out.push({ index: i, moneda: m });
  }
  return out;
}
/**
 * Convierte un monto de `moneda` a `target` con el canon único.
 * Lanza si no hay un tipo de cambio confiable: en este módulo el contrato es
 * fallar fuerte, nunca sumar monedas distintas como si fueran la misma.
 */
function convertirFila(
  monto: number,
  moneda: Moneda,
  target: Moneda,
  tcUSD: number,
  tcEUR: number,
): number {
  const factor = factorEntreMonedas(moneda, target, { usd: tcUSD, eur: tcEUR });
  if (factor === null) {
    throw new Error(`TC requerido para conversión: no hay tipo de cambio confiable de ${moneda} a ${target}`);
  }
  return multiplyMoney(monto, factor);
}


/**
 * Suma estricta a una moneda objetivo. Convierte vía TC las filas cuya
 * `moneda` difiera del `target` y reporta cuáles fueron mixtas. La conversión
 * nunca se omite: si hay filas mixtas y `tcUSD <= 0` (o `tcEUR <= 0` cuando
 * aparece EUR) lanza `Error` en lugar de colapsar silenciosamente a TC=1.
 */
export function sumarEnMoneda(
  items: ReadonlyArray<MontoEnMoneda>,
  target: Moneda,
  tcUSD: number,
  tcEUR: number,
): SumaMonedaResult {
  const filasMixtas = detectarFilasMixtas(items, target);
  const homogenea = filasMixtas.length === 0;

  if (!homogenea) {
    const monedasInvolucradas = new Set<string>([target, ...filasMixtas.map((f) => f.moneda)]);
    const necesitaUSD = monedasInvolucradas.has("USD");
    const necesitaEUR = monedasInvolucradas.has("EUR");
    if (necesitaUSD && (!Number.isFinite(tcUSD) || tcUSD <= 0)) {
      throw new Error('TC requerido para conversión: tipoCambioUSD inválido con filas en moneda distinta al target');
    }
    if (necesitaEUR && (!Number.isFinite(tcEUR) || tcEUR <= 0)) {
      throw new Error('TC requerido para conversión: tipoCambioEUR inválido con filas EUR');
    }
  }

  // Fast path (canary de performance): si todas las filas ya vienen en la
  // moneda target no hay FX, así que acumulamos en centavos enteros. Es
  // aritmética equivalente a `currency(x, { precision: 2 }).add(...)` pero sin
  // instanciar un objeto por fila (hot path en tablas de miles de conceptos).
  if (homogenea) {
    // B-21: el redondeo por fila usa la primitiva canónica `roundMoney`
    // ("half away from zero", idéntica a `ROUND(numeric,2)` de Postgres). Con
    // `Math.round(monto * 100)` los montos negativos divergían de la BD
    // (−2.505 → −2.50 aquí vs −2.51 en Postgres).
    let centavos = 0;
    for (let i = 0; i < items.length; i++) {
      centavos += Math.round(roundMoney(items[i].monto) * 100);
    }
    return { total: centavos / 100, filasMixtas, homogenea };
  }

  // Camino mixto: memorizamos el factor por moneda para no recalcularlo por fila.
  const factores = new Map<Moneda, number>();
  let centavos = 0;
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    // B.3 (R3-BL-1): una divisa que no sea MXN/USD/EUR NO se puede convertir.
    // Antes se coaccionaba al `target` y un monto en GBP se sumaba como si ya
    // fuera dólares. Ahora falla fuerte, igual que `aUSD`.
    if (!esMoneda(item.moneda)) {
      throw new Error(
        `Moneda no soportada en la suma: ${item.moneda}. Captura el importe en MXN, USD o EUR.`,
      );
    }
    const moneda = item.moneda;

    let factor = factores.get(moneda);
    if (factor === undefined) {
      factor = factorEntreMonedas(moneda, target, { usd: tcUSD, eur: tcEUR }) ?? NaN;
      if (!Number.isFinite(factor)) {
        throw new Error(
          `TC requerido para conversión: no hay tipo de cambio confiable de ${moneda} a ${target}`,
        );
      }
      factores.set(moneda, factor);
    }
    // B-21: la fila convertida se redondea con la primitiva exacta.
    centavos += Math.round(multiplyMoney(item.monto, factor) * 100);
  }
  const total = centavos / 100;


  return { total, filasMixtas, homogenea };
}

/**
 * Suma una lista de montos convirtiéndolos a USD.
 * Wrapper de `sumarEnMoneda(..., 'USD', ...).total` para compatibilidad.
 */
export function sumarEnUSD(
  items: MontoEnMoneda[],
  tcUSD: number,
  tcEUR: number,
): number {
  // FIX-11 (Fase 4): eliminado el fallback silencioso TC=1. Cuando falta el
  // TC de USD, sólo sumamos filas que YA vienen en USD; el resto se ignora
  // y la UI muestra el banner `tcMissing` para forzar la captura.
  return sumarEnMoneda(items, 'USD', tcUSD, tcEUR).total;
}

/**
 * Convierte un monto único a USD (wrapper conveniente).
 *
 * Si `moneda` ≠ 'USD' valida que `tcUSD` (y `tcEUR` para EUR) sean finitos y > 0.
 * Antes devolvía silenciosamente `Infinity`/`NaN` cuando el TC venía en 0, lo
 * cual se propagaba a totales financieros. Ahora lanza explícitamente — la UI
 * debe esperar a tener TC vigente antes de llamar este helper.
 *
 * BL-15: una moneda que no sea USD/MXN/EUR devuelve `null` (no hay T/C con el
 * cual convertir). Antes se devolvía el monto tal cual, etiquetado como USD:
 * un importe en otra divisa se sumaba como si ya fuera dólares.
 */
export function aUSD(monto: number, moneda: string, tcUSD: number, tcEUR: number): number | null {
  if (moneda === 'USD') return monto;
  if (moneda !== 'MXN' && moneda !== 'EUR') return null;
  if (!Number.isFinite(tcUSD) || tcUSD <= 0) {
    throw new Error('TC requerido para conversión: tipoCambioUSD inválido (0/NaN) al convertir a USD');
  }
  if (moneda === 'EUR' && (!Number.isFinite(tcEUR) || tcEUR <= 0)) {
    throw new Error('TC requerido para conversión: tipoCambioEUR inválido (0/NaN) al convertir EUR a USD');
  }
  return convertirFila(monto, moneda as Moneda, 'USD', tcUSD, tcEUR);
}


