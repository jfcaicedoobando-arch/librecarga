/**
 * Cálculos derivados del formulario de "Registrar pago" (extraído de
 * `DialogRegistrarPago` para mantener el componente ≤200 líneas).
 */
import Decimal from "decimal.js";
import { formaPagoCobroValida } from "./formaPagoCobro";
import { tieneSaldoMonetario, TOLERANCIA_SOBREPAGO } from "@/lib/financial/toleranciaPago";
import { validarFechaPago } from "@/lib/financial/validarFechaPago";

export interface RatesTc {
  usdMxn: number;
  eurMxn: number;
  fechaAplicada?: string;
  fuente?: string;
  /** EC-10: true cuando el TC viene del respaldo operativo (no fiscal). */
  esFallback?: boolean;
  /** Respaldo exclusivo de EUR aunque el USD sea fiable. */
  eurEsFallback?: boolean;
}

/**
 * Aplica el TC pesos-por-divisa igual que `public.convertir_monto_pago_a_factura`:
 * pago en MXN sobre factura extranjera divide; pago extranjero sobre factura en
 * MXN multiplica. Sin TC devuelve 0 (nunca paridad 1:1).
 */
export function aplicarTcPago(
  monto: number,
  monedaPago: string,
  monedaFactura: string,
  tcPago: number | null,
): number {
  if (monedaPago === monedaFactura) return monto;
  if (tcPago === null || !(tcPago > 0) || !Number.isFinite(monto) || !Number.isFinite(tcPago)) return 0;
  return (
    monedaPago === "MXN"
      ? new Decimal(monto).div(tcPago)
      : new Decimal(monto).times(tcPago)
  )
    .toDecimalPlaces(4, Decimal.ROUND_HALF_UP)
    .toNumber();
}


/**
 * TC que espera la BD en `pagos_factura.tipo_cambio`: **pesos por unidad de
 * divisa** (p. ej. 17.0627 MXN/USD), la misma convención de
 * `public.convertir_monto_pago_a_factura`. Antes aquí se mandaba la razón
 * pago→factura (0.0586 USD/MXN) y el trigger `trg_pagos_factura_monto_convertido`
 * dividía entre ella, inflando el monto aplicado (~×291).
 * `null` = cruce no soportado por la BD (USD↔EUR) o sin TC confiable.
 */
export function tcParaPago(
  monedaPago: string,
  monedaFactura: string,
  rates: RatesTc | undefined,
): number | null {
  if (monedaPago === "MXN" && monedaFactura === "MXN") return 1;
  const extranjera = monedaPago === "MXN" ? monedaFactura : monedaPago;
  // La BD sólo convierte cruces con MXN en una de las patas.
  if (monedaPago !== monedaFactura && monedaPago !== "MXN" && monedaFactura !== "MXN") return null;
  const tc = extranjera === "USD" ? rates?.usdMxn : extranjera === "EUR" ? rates?.eurMxn : null;
  return tc && Number.isFinite(tc) && tc >= TC_MIN && tc <= TC_MAX ? tc : null;
}

export function requiereTcPago(monedaPago: string, monedaFactura: string): boolean {
  return monedaPago !== "MXN" || monedaFactura !== "MXN";
}

export function crucePagoNoSoportado(monedaPago: string, monedaFactura: string): boolean {
  return monedaPago !== monedaFactura && monedaPago !== "MXN" && monedaFactura !== "MXN";
}

export interface DerivadosPago {
  montoNum: number;
  montoAplicado: number;
  tipoCambio: number;
  excede: boolean;
  tcBloqueado: boolean;
  /** EC-10: valuación de divisa apoyada en el TC de respaldo. */
  tcRespaldo: boolean;
  /** Cruce USD↔EUR: la BD no lo convierte (LC_PAGO_CRUCE_NO_SOPORTADO). */
  cruceNoSoportado: boolean;
  errorFecha: string | null;
  /** B-4 (v14-2): factura PUE con cobro menor al saldo (PUE = una exhibición). */
  pueIncompleto: boolean;
  formaPagoInvalida: boolean;
  invalido: boolean;
}

/** Deriva montos, TC y validaciones del renglón de captura del pago. */
export function derivarEstadoPago(a: {
  monto: string;
  monedaPago: string;
  fecha: string;
  hoy: string;
  monedaFactura: string;
  fechaEmision?: string | null;
  saldo: number;
  rates: RatesTc | undefined;
  /** B-4: método de pago de la factura; `PUE` exige liquidar en una exhibición. */
  metodoPagoFactura?: string | null;
  formaPago?: string;
  /** TC convenido con el cliente (Guía REP, EquivalenciaDR). "" = usar DOF. */
  tcManual?: string;
}): DerivadosPago {
  const montoNum = Number(a.monto) || 0;
  const { tcPago, usaManual } = resolverTc(a.monedaPago, a.monedaFactura, a.rates, a.tcManual);
  // El equivalente en pantalla se calcula con el MISMO TC que guardará la BD
  // (pesos por divisa), así el "Equivalente" coincide con el monto aplicado real.
  const montoAplicado = aplicarTcPago(montoNum, a.monedaPago, a.monedaFactura, tcPago);
  // BUG-15: tolerancia canónica de sobrepago (medio centavo) compartida con
  // CobroLoteRenglon — antes aquí era 0.01 y allá 0.009.
  const excede = montoAplicado > a.saldo + TOLERANCIA_SOBREPAGO;
  const tipoCambio = tcPago ?? 0;
  // FE-01 / UIA-01: cross-moneda sin TC confiable (p. ej. exchange-rates caído)
  // → bloqueamos el submit en vez de dejar el insert reventar contra el CHECK
  // (tipo_cambio > 0) con un 23514 crudo.
  // EC-10: si el TC de la divisa es respaldo operativo, también bloqueamos
  // su valuación (incluso misma moneda): un REP timbrado con TC estimado es
  // un error fiscal, no sólo de visualización.
  const tcRespaldo = !usaManual && requiereTcPago(a.monedaPago, a.monedaFactura) && esRespaldo(a.rates, a.monedaPago, a.monedaFactura);
  // La BD sólo soporta cruces con MXN en una pata (LC_PAGO_CRUCE_NO_SOPORTADO).
  const cruceNoSoportado =
    crucePagoNoSoportado(a.monedaPago, a.monedaFactura);
  const tcBloqueado = tcRespaldo || cruceNoSoportado || tcPago === null;
  // FE-03 / UIA-06: fecha futura o anterior a la emisión distorsiona REP y aging.
  const errorFecha = validarFechaPago(a.fecha, a.hoy, a.fechaEmision);
  // PUE debe cubrir toda deuda monetaria: mismo ROUND(saldo - aplicado, 2)
  // que _assert_pago_pue_exhibicion_unica, sin modificar el aplicado exacto.
  const pueIncompleto =
    a.metodoPagoFactura === "PUE" && montoAplicado > 0 &&
    tieneSaldoMonetario(a.saldo, montoAplicado);
  const formaPagoInvalida = a.metodoPagoFactura === "PPD" && !formaPagoCobroValida(a.formaPago);
  return {
    montoNum,
    montoAplicado,
    tipoCambio,
    excede,
    tcBloqueado,
    tcRespaldo,
    cruceNoSoportado,
    errorFecha,
    pueIncompleto,
    formaPagoInvalida,
    invalido: formaPagoInvalida || montoNum <= 0 || excede || tcBloqueado || errorFecha !== null || pueIncompleto,
  };
}

/** Banda de `_assert_tc_banda()` en BD (MXN por USD/EUR). */
export const TC_MIN = 5;
export const TC_MAX = 40;

/** undefined = sin captura manual; null = capturado pero fuera de banda. */
export function tcManualValido(v: string | undefined): number | null | undefined {
  if (!v || !v.trim()) return undefined;
  const n = Number(v);
  return Number.isFinite(n) && n >= TC_MIN && n <= TC_MAX ? n : null;
}

/** TC que deja el saldo en ceros: pesos ÷ saldo, 4 decimales (redondeo FIX). */
export function tcCuadreExacto(montoMxn: number, saldo: number): number | null {
  if (!Number.isFinite(montoMxn) || !Number.isFinite(saldo) || !(montoMxn > 0) || !(saldo > 0)) return null;
  return new Decimal(montoMxn).div(saldo).toDecimalPlaces(4, Decimal.ROUND_HALF_UP).toNumber();
}

export function esRespaldo(r: RatesTc | undefined, mp: string, mf: string): boolean {
  return r?.esFallback === true ||
    ((mp === "EUR" || mf === "EUR") && r?.eurEsFallback === true);
}

/** TC convenido (si hay y aplica) o DOF de la fecha. */
function resolverTc(mp: string, mf: string, rates: RatesTc | undefined, tcManual?: string) {
  const manual = tcManualValido(tcManual);
  const usaManual = manual !== undefined && requiereTcPago(mp, mf);
  return { usaManual, tcPago: usaManual ? manual : tcParaPago(mp, mf, rates) };
}
