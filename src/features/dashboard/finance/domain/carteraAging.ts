/**
 * CANON ÚNICO del aging (antigüedad de saldos) expresado en MXN.
 *
 * El dashboard financiero tenía su propia escala (0-15 / 16-30 / …) mientras
 * `/cobranza/aging` y `/reportes/cartera` usaban la escala oficial
 * (1-30 / 31-60 / 61-90 / +90): la misma deuda aparecía repartida distinto
 * según la pantalla. Aquí se calcula una sola vez, con los cortes de
 * `@/lib/aging/buckets` y la conversión oficial `aMxn`.
 */
import { CUBETAS_AGING, bucketDeDias, type CubetaAging } from "@/lib/aging/buckets";
import { aMxn } from "@/lib/financial/convertir";
import { roundMoney } from "@/lib/financial/financialUtils";

export type AgingMxn = Record<CubetaAging, number>;

/** Cubetas vencidas (todas menos "vigente"), en orden de severidad. */
export const CUBETAS_VENCIDAS: readonly CubetaAging[] = CUBETAS_AGING.filter(
  (c) => c !== "vigente",
);

export interface ResumenAgingMxn {
  buckets: AgingMxn;
  /** Suma de las cubetas vencidas (excluye "vigente"). */
  totalVencido: number;
  /** Facturas en moneda extranjera excluidas por falta de TC confiable. */
  sinTipoCambio: number;
}

export function agingVacio(): AgingMxn {
  return CUBETAS_AGING.reduce((acc, c) => {
    acc[c] = 0;
    return acc;
  }, {} as AgingMxn);
}

export interface FilaAging {
  saldo: number | null | undefined;
  moneda: string | null | undefined;
  tipo_cambio?: number | null;
  dias_vencido: number | null | undefined;
}

/** Reparte saldos en las cubetas oficiales, convirtiendo cada uno a MXN. */
export function resumirAgingMxn(rows: readonly FilaAging[]): ResumenAgingMxn {
  const buckets = agingVacio();
  let sinTipoCambio = 0;

  for (const f of rows ?? []) {
    const saldo = Number(f.saldo ?? 0) || 0;
    if (saldo <= 0) continue;
    const conv = aMxn(saldo, f.moneda, f.tipo_cambio);
    if (!conv.completo) {
      sinTipoCambio += 1;
      continue;
    }
    buckets[bucketDeDias(Number(f.dias_vencido ?? 0) || 0)] += conv.monto;
  }

  for (const c of CUBETAS_AGING) buckets[c] = roundMoney(buckets[c]);
  const totalVencido = roundMoney(
    CUBETAS_VENCIDAS.reduce((sum, c) => sum + buckets[c], 0),
  );

  return { buckets, totalVencido, sinTipoCambio };
}

export const MONEDAS_AGING = ["MXN", "USD", "EUR"] as const;
export type MonedaAging = (typeof MONEDAS_AGING)[number];

export interface ResumenAgingMoneda {
  moneda: string;
  buckets: AgingMxn;
  /** Suma de las cubetas vencidas (excluye "vigente") en su moneda original. */
  totalVencido: number;
}

export interface ResumenAgingPorMoneda {
  monedas: ResumenAgingMoneda[];
  tieneVencido: boolean;
}

/**
 * Reparte saldos vencidos en las cubetas oficiales separando por código ISO de
 * moneda (MXN, USD, EUR u otras) sin mezclar ni convertir divisas entre sí.
 */
export function resumirAgingPorMoneda(rows: readonly FilaAging[]): ResumenAgingPorMoneda {
  const porMoneda = new Map<string, AgingMxn>();

  for (const f of rows ?? []) {
    const saldo = Number(f.saldo ?? 0) || 0;
    if (saldo <= 0) continue;
    const moneda = (f.moneda ?? "MXN").trim().toUpperCase() || "MXN";
    let buckets = porMoneda.get(moneda);
    if (!buckets) {
      buckets = agingVacio();
      porMoneda.set(moneda, buckets);
    }
    buckets[bucketDeDias(Number(f.dias_vencido ?? 0) || 0)] += saldo;
  }

  const base = new Set<string>(MONEDAS_AGING);
  const extras = [...porMoneda.keys()]
    .filter((m) => !base.has(m))
    .sort((a, b) => a.localeCompare(b));
  const orden = [...MONEDAS_AGING, ...extras];

  const monedas: ResumenAgingMoneda[] = [];
  for (const moneda of orden) {
    const buckets = porMoneda.get(moneda);
    if (!buckets) continue;
    for (const c of CUBETAS_AGING) buckets[c] = roundMoney(buckets[c]);
    const totalVencido = roundMoney(
      CUBETAS_VENCIDAS.reduce((sum, c) => sum + buckets[c], 0),
    );
    if (totalVencido > 0) {
      monedas.push({ moneda, buckets, totalVencido });
    }
  }

  return { monedas, tieneVencido: monedas.length > 0 };
}
