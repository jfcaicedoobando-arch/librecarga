/**
 * Clasificación, conversión de moneda y armado de filas de reconciliación.
 */
import {
  TOLERANCIA_CONCILIACION,
  type CCRow,
  type EstatusRenglon,
  type FacturaVinculada,
  type FilaReconciliacion,
  type PFCRow,
} from "./reconciliacionCostos.tipos";
import { conceptosConAjustesVerificables, esAjustePresupuestario, esFacturaVigente } from "./reconciliacionCostos.ajustes";
import type { SaldoFacturaReconciliacion } from "./reconciliacionCostos.lecturas";
import Decimal from "decimal.js";
import { roundMoney } from "@/lib/financial/financialUtils";

export function calcularDesviacionPct(cotizado: number, real: number): number {
  if (cotizado === 0) return real === 0 ? 0 : real > 0 ? 100 : -100;
  return ((real - cotizado) / Math.abs(cotizado)) * 100;
}

/**
 * Clasifica un renglón cotizado según el monto realmente facturado por
 * proveedor. Umbral ±`TOLERANCIA_CONCILIACION` (1%) para absorber redondeo/IVA.
 */
export function clasificarRenglon(
  cotizado: number,
  real: number,
  tieneFacturas: boolean,
): EstatusRenglon {
  if (!tieneFacturas) return "sin_match";
  if (cotizado === 0) return real !== 0 ? "excedente" : "conciliado";
  const superior = cotizado + Math.abs(cotizado) * TOLERANCIA_CONCILIACION;
  const inferior = cotizado - Math.abs(cotizado) * TOLERANCIA_CONCILIACION;
  if (real > superior) return "excedente";
  if (real < inferior) return "parcial";
  return "conciliado";
}

/**
 * MNY-NEW-03 — convierte el monto vinculado (que está en la moneda de la
 * factura del proveedor) a la moneda del concepto de costo. Devuelve `null`
 * cuando no se puede convertir con certeza: nunca 1:1 silencioso.
 */
export function convertirMontoVinculo(
  monto: number,
  monedaFactura: string | null,
  monedaConcepto: string,
  tipoCambioUsd: number | null,
): number | null {
  const origen = (monedaFactura ?? "").trim().toUpperCase();
  const destino = (monedaConcepto ?? "").trim().toUpperCase();
  if (!origen || !destino) return null;
  if (origen === destino) return monto;
  const tc = tipoCambioUsd && tipoCambioUsd > 0 ? tipoCambioUsd : null;
  if (!tc) return null;
  if (!Number.isFinite(monto)) return null;
  if (origen === "USD" && destino === "MXN") return new Decimal(monto).times(tc).toNumber();
  if (origen === "MXN" && destino === "USD") return new Decimal(monto).div(tc).toNumber();
  return null;
}

function montoNetoVinculo(v: PFCRow, ajuste: boolean): number {
  // El delta sintético es trazabilidad. Las partidas ordinarias usan el mismo
  // neto de AUD72: monto × COALESCE(NULLIF(cantidad, 0), 1), antes del FX.
  const cantidad = ajuste || v.cantidad == null || Number(v.cantidad) === 0 ? 1 : Number(v.cantidad);
  if (!Number.isFinite(cantidad)) throw new Error("No se puede conciliar una partida con cantidad inválida.");
  return new Decimal(Number(v.monto) || 0).times(cantidad).toNumber();
}

function aVinculo(
  v: PFCRow,
  monedaConcepto: string,
  ajuste: boolean,
  saldos?: ReadonlyMap<string, SaldoFacturaReconciliacion>,
): FacturaVinculada | null {
  const pf = v.proveedor_facturas;
  if (!pf) return null;
  const original = montoNetoVinculo(v, ajuste);
  const monedaFactura = pf.moneda ?? null;
  const convertido = convertirMontoVinculo(
    original,
    monedaFactura,
    monedaConcepto,
    pf.tipo_cambio_usd == null ? null : Number(pf.tipo_cambio_usd),
  );
  const s = saldos?.get(pf.id);
  return {
    proveedor_factura_id: pf.id,
    folio_interno: pf.folio_interno ?? null,
    folio_proveedor: pf.folio_proveedor,
    fecha_emision: pf.fecha_emision ?? null,
    fecha_vencimiento: pf.fecha_vencimiento ?? null,
    estatus_pago: pf.estado ?? null,
    descripcion: v.descripcion ?? null,
    monto: convertido ?? 0,
    monto_original: original,
    moneda: monedaFactura,
    excluida: convertido === null,
    motivo_exclusion:
      convertido === null
        ? `Moneda distinta (${monedaFactura ?? "sin moneda"} vs ${monedaConcepto}) sin tipo de cambio`
        : null,
    ...(s ? { pagado: s.pagado, notas_credito: s.notas_credito, saldo: s.saldo } : {}),
  };
}

export function buildFilasReconciliacion(
  conceptos: CCRow[],
  vinculos: PFCRow[],
  saldos?: ReadonlyMap<string, SaldoFacturaReconciliacion>,
): FilaReconciliacion[] {
  const porConcepto = new Map<string, PFCRow[]>();
  for (const v of vinculos) {
    if (!v.concepto_costo_id || !esFacturaVigente(v.proveedor_facturas)) continue;
    // v13.505.0 — una factura Cancelada (p. ej. cancelada ante el SAT) no
    // cuenta como facturada: el concepto vuelve a quedar "sin factura".
    const arr = porConcepto.get(v.concepto_costo_id) ?? [];
    arr.push(v);
    porConcepto.set(v.concepto_costo_id, arr);
  }
  return conceptosConAjustesVerificables(conceptos, vinculos).map((c) => {
    const ajuste = esAjustePresupuestario(c);
    const facs = (porConcepto.get(c.id) ?? [])
      .map((v) => aVinculo(v, c.moneda, ajuste, saldos))
      .filter((f): f is FacturaVinculada => f !== null);
    const comparables = facs.filter((f) => !f.excluida);
    const excluidas = ajuste ? 0 : facs.length - comparables.length;
    const real = ajuste
      ? 0
      : roundMoney(
          comparables.reduce((s, f) => s.plus(Number.isFinite(f.monto) ? f.monto : 0), new Decimal(0)).toNumber(),
        );
    const cotizado = Number(c.monto) || 0;
    // Con vínculos sin TC la variación no es interpretable: se reporta 0 y el
    // estatus `no_comparable` indica a las vistas que deben mostrar N/D.
    // P1-A: sin factura la diferencia no existe (N/D), no es ahorro de -100%.
    const sinDato = excluidas > 0 || (!ajuste && comparables.length === 0);
    const diferencia = sinDato
      ? 0
      : roundMoney(new Decimal(real).minus(Number.isFinite(cotizado) ? cotizado : 0).toNumber());
    return {
      concepto_costo_id: c.id,
      embarque_id: c.embarque_id,
      origen: c.origen ?? null,
      cotizacion_costo_origen_id: c.cotizacion_costo_origen_id ?? null,
      concepto: c.concepto,
      proveedor_nombre: c.proveedor_nombre,
      moneda: c.moneda,
      cotizado,
      real_facturado: real,
      diferencia,
      desviacion_pct: sinDato || ajuste ? 0 : calcularDesviacionPct(cotizado, real),
      estado_liquidacion: c.estado_liquidacion,
      // Con vínculos sin TC el facturado es parcial: nunca se presenta como
      // ahorro/sobrecosto definitivo.
      estatus_renglon: ajuste ? "ajuste" : excluidas > 0
        ? "no_comparable"
        : clasificarRenglon(cotizado, real, comparables.length > 0),
      facturas: facs,
      vinculos_excluidos: excluidas,
      ajuste_presupuestario: ajuste,
    };
  });
}
