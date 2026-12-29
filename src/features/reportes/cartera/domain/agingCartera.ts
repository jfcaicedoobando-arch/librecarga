import Decimal from "decimal.js";
import { formatTipoCambio } from "@/lib/formatters/numbers";
import { tieneSaldoMonetario } from "@/lib/financial/toleranciaPago";
import { multiplyMoney } from "@/lib/financial/financialUtils";
/**
 * Dominio puro del reporte contable de Cartera y Antigüedad (CxC + CxP).
 *
 * Calcula cubetas de antigüedad contra una fecha de corte y valúa cada saldo
 * en pesos por dos vías: el TC histórico con el que se registró la factura y
 * el TC DOF de la fecha de corte (revaluación). La diferencia entre ambos es
 * la diferencia cambiaria del periodo.
 *
 * Sin red ni React.
 */

import {
  bucketDeDias,
  CUBETAS_AGING,
  CUBETA_LABELS_LARGAS,
  type CubetaAging,
} from "@/lib/aging/buckets";
import { diasVencidos } from "@/lib/date/dateOnly";

/** Cubetas y etiquetas compartidas con `/cobranza/aging` y `/compras/aging`. */
export { bucketDeDias };
export const BUCKETS_AGING = CUBETAS_AGING;
export type BucketAging = CubetaAging;
export const BUCKET_AGING_LABELS = CUBETA_LABELS_LARGAS;

/** TC DOF usado para revaluar al corte. */
export interface TcCorte {
  usdMxn: number;
  eurMxn: number | null;
  /** Fecha de publicación DOF realmente usada. */
  fecha: string;
  /** `false` cuando se usó el último registro anterior a la fecha de corte. */
  exacto: boolean;
}

/** Factura pendiente, normalizada desde CxC o CxP. */
export interface FacturaCartera {
  id: string;
  folio: string;
  contraparte: string;
  expediente: string;
  moneda: string;
  /** Saldo pendiente en la moneda de la factura. */
  saldo: number;
  fechaEmision: string;
  fechaVencimiento: string | null;
  /** TC con el que se registró la factura (1 cuando es MXN). */
  tipoCambio: number;
}

export interface FilaCartera extends FacturaCartera {
  diasVencido: number;
  bucket: BucketAging;
  mxnHistorico: number;
  mxnCorte: number;
  diferencia: number;
}

export interface TotalesCartera {
  conteo: number;
  mxnHistorico: number;
  mxnCorte: number;
  diferencia: number;
}

export interface TotalBucket extends TotalesCartera {
  bucket: BucketAging;
}

function round2(n: number): number {
  if (!Number.isFinite(n) || n === 0) return 0;
  return new Decimal(n).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber();
}

/** Días vencidos de una factura al corte (0 o negativo = aún no vence). */
export function diasVencidoAlCorte(
  fechaVencimiento: string | null,
  fechaCorte: string,
): number {
  if (!fechaVencimiento) return 0;
  if (Number.isNaN(Date.parse(fechaVencimiento)) || Number.isNaN(Date.parse(fechaCorte))) return 0;
  return diasVencidos(fechaVencimiento, fechaCorte);
}

/** TC del corte aplicable a una moneda (1 para MXN, null si no hay dato). */
export function tcCorteDeMoneda(moneda: string, tc: TcCorte | null): number | null {
  const m = (moneda || "MXN").toUpperCase();
  if (m === "MXN") return 1;
  if (!tc) return null;
  if (m === "USD") return tc.usdMxn > 0 ? tc.usdMxn : null;
  if (m === "EUR") return tc.eurMxn && tc.eurMxn > 0 ? tc.eurMxn : null;
  return null;
}

/** Valúa una factura al histórico y al corte. */
export function valuarFactura(
  f: FacturaCartera,
  tc: TcCorte | null,
): { mxnHistorico: number; mxnCorte: number; diferencia: number } {
  const esMxn = (f.moneda || "MXN").toUpperCase() === "MXN";
  const tcAlCorte = tcCorteDeMoneda(f.moneda, tc);
  // Ola 4 · N47: sin TC histórico confiable no hay valuación histórica; se
  // reporta al TC del corte (si existe) en lugar de un falso 0.
  if (!esMxn && !(f.tipoCambio > 0)) {
    const mxn = tcAlCorte ? multiplyMoney(f.saldo, tcAlCorte) : 0;
    return { mxnHistorico: mxn, mxnCorte: mxn, diferencia: 0 };
  }
  const tcHist = esMxn ? 1 : f.tipoCambio;
  const mxnHistorico = multiplyMoney(f.saldo, tcHist);
  // Sin TC del corte disponible se conserva el histórico para no inventar cifras.
  const mxnCorte = multiplyMoney(f.saldo, tcAlCorte ?? tcHist);
  return {
    mxnHistorico,
    mxnCorte,
    diferencia: new Decimal(mxnCorte).minus(mxnHistorico).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber(),
  };
}

/** Filas del reporte: sólo facturas con saldo, ordenadas de más vencida a menos. */
export function construirFilasCartera(
  facturas: readonly FacturaCartera[],
  fechaCorte: string,
  tc: TcCorte | null,
): FilaCartera[] {
  return (facturas ?? [])
    .filter((f) => tieneSaldoMonetario(f.saldo))
    .map((f) => {
      const diasVencido = diasVencidoAlCorte(f.fechaVencimiento, fechaCorte);
      return {
        ...f,
        diasVencido,
        bucket: bucketDeDias(diasVencido),
        ...valuarFactura(f, tc),
      };
    })
    .sort((a, b) => b.diasVencido - a.diasVencido);
}

function vacio(): TotalesCartera {
  return { conteo: 0, mxnHistorico: 0, mxnCorte: 0, diferencia: 0 };
}

function agregar(acc: TotalesCartera, f: FilaCartera) {
  acc.conteo++;
  acc.mxnHistorico = round2(acc.mxnHistorico + f.mxnHistorico);
  acc.mxnCorte = round2(acc.mxnCorte + f.mxnCorte);
  acc.diferencia = round2(acc.diferencia + f.diferencia);
}

function porCubeta(filas: readonly FilaCartera[], total?: TotalesCartera): TotalBucket[] {
  const buckets = BUCKETS_AGING.map(bucket => ({ bucket, ...vacio() }));
  const porClave = new Map(buckets.map(b => [b.bucket, b]));
  for (const fila of filas) {
    const destino = porClave.get(fila.bucket);
    if (destino) agregar(destino, fila);
    if (total) agregar(total, fila);
  }
  return buckets;
}

export function resumirBloqueCartera(filas: readonly FilaCartera[]) {
  const total = vacio();
  const buckets = porCubeta(filas, total);
  return { total, buckets };
}

/** Totales por cubeta, siempre en el mismo orden (incluye cubetas vacías). */
export function totalesPorBucket(filas: readonly FilaCartera[]): TotalBucket[] {
  return porCubeta(filas);
}

/** Gran total del bloque (CxC o CxP). */
export function totalCartera(filas: readonly FilaCartera[]): TotalesCartera {
  const total = vacio();
  for (const fila of filas) agregar(total, fila);
  return total;
}

/** Leyenda del TC usado para el encabezado del reporte. */
export function leyendaTcCorte(tc: TcCorte | null): string {
  if (!tc) return "Sin TC DOF disponible — los montos en divisa se muestran al TC histórico.";
  const eurSeg = tc.eurMxn && tc.eurMxn > 0 ? ` · EUR/MXN ${formatTipoCambio(tc.eurMxn)}` : "";
  const base = `TC DOF USD/MXN ${formatTipoCambio(tc.usdMxn)}${eurSeg}`;
  return tc.exacto ? `${base} (aplicable al día del corte)` : `${base} (último registro del ${tc.fecha})`;
}
