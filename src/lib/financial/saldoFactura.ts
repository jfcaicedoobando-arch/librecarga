import { tieneSaldoMonetario } from "@/lib/financial/toleranciaPago";
/**
 * A1 (auditoría 2026-07-29) — Canon ÚNICO del saldo de factura en el cliente.
 *
 * saldo = max(0, total − Σ pagos vigentes − Σ NC aplicadas).
 * Las NC deben llegar pre-filtradas (estado "Aplicada" y sin `deleted_at`).
 * Función pura (sin I/O) para poder testearse aislada.
 *
 * Espejo EXACTO de `public._saldo_factura_calc` (Ola v17):
 *  - los pagos con REP cancelado están ANULADOS y no cuentan;
 *  - sólo `Cancelada` y `Sustituida` fuerzan saldo 0.
 *
 * Ola v17: se ELIMINÓ el atajo "si estado = Pagada entonces saldo 0". Ese
 * atajo hacía que el saldo dependiera del estado y el estado del saldo
 * (circularidad): una factura marcada "Pagada" cuyo único pago quedó anulado
 * por cancelación del REP seguía reportando saldo 0 (bug F1015).
 *
 * NO reimplementar esta fórmula en componentes ni services.
 */

import Decimal from "decimal.js";

export interface PagoAplicadoLike {
  monto_aplicado_factura?: number | string | null;
  /**
   * v13.823.295 — un pago cuyo REP quedó cancelado ante el SAT está ANULADO:
   * se conserva como antecedente fiscal pero NO cuenta para cobrado ni saldo
   * (mismo criterio que `public.pago_rep_anulado`). Si la lectura no trae la
   * columna, el pago se considera vigente (compatibilidad).
   */
  estado_rep?: string | null;
}

export interface NotaCreditoAplicadaLike {
  monto?: number | string | null;
}

export interface SaldoFactura {
  total: number;
  pagado: number;
  notasCredito: number;
  saldo: number;
  liquidada: boolean;
}

const num = (v: unknown): number => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

/**
 * Estados en los que la factura NO puede tener saldo por cobrar.
 * Espejo de `public._saldo_factura_calc`: 'Pagada' NO está aquí (sería
 * circular) y 'Borrador' tampoco (un CFDI sin timbrar sí se debe cobrar).
 */
export const ESTADOS_SIN_SALDO = [
  "Cancelada",
  "Sustituida",
] as const;


export function esEstadoSinSaldo(estado?: string | null): boolean {
  return !!estado && (ESTADOS_SIN_SALDO as readonly string[]).includes(estado);
}

/**
 * v13.823.295 — Pago ANULADO: su REP fue cancelado ante el SAT. No suma a
 * cobrado ni reduce el saldo (espejo de `public.pago_rep_anulado`).
 */
export function esPagoAnulado(pago: PagoAplicadoLike): boolean {
  return (pago.estado_rep ?? "").trim().toLowerCase() === "cancelado";
}

/**
 * N9 (v13.823.390) — `saldoServidor` es el saldo canónico calculado por la BD
 * (`public.saldo_factura`), que ya convierte las notas de crédito a la moneda
 * de la factura. Cuando llega, MANDA: el cliente no vuelve a sumar `nc.monto`
 * en crudo (una factura MXN con NC en USD mostraba un saldo equivocado y podía
 * inducir un pago que la BD luego rechaza). La conversión NO se duplica en
 * TypeScript: las NC convertidas se derivan de la identidad del canon
 * (total − pagos vigentes − saldo).
 */
export function calcularSaldoFactura(
  total: number,
  pagos: readonly PagoAplicadoLike[] = [],
  notasCredito: readonly NotaCreditoAplicadaLike[] = [],
  estadoFactura?: string | null,
  saldoServidor?: number | null,
): SaldoFactura {
  const totalFactura = num(total);
  // Aplicaciones FX y NC convertidas conservan subcentavos: sumar y restar
  // antes de clasificar evita convertir 1.16 - 1.155 en un falso saldo cero.
  const pagado = pagos.filter((p) => !esPagoAnulado(p))
    .reduce((s, p) => s.plus(num(p.monto_aplicado_factura)), new Decimal(0)).toNumber();
  const sinSaldo = esEstadoSinSaldo(estadoFactura);
  const usaServidor = !sinSaldo && typeof saldoServidor === "number" && Number.isFinite(saldoServidor);
  const ncLocal = notasCredito.reduce((s, n) => s.plus(num(n.monto)), new Decimal(0)).toNumber();
  const ncServidor = usaServidor
    ? Math.max(0, new Decimal(totalFactura).minus(pagado).minus(saldoServidor as number).toNumber())
    : ncLocal;
  const nc = usaServidor ? ncServidor : ncLocal;
  const bruto = usaServidor
    ? (saldoServidor as number)
    : new Decimal(totalFactura).minus(pagado).minus(nc).toNumber();
  const saldo = sinSaldo || bruto <= 0 ? 0 : bruto;

  return {
    total: totalFactura,
    pagado,
    notasCredito: nc,
    saldo,
    liquidada: !tieneSaldoMonetario(saldo),
  };
}


