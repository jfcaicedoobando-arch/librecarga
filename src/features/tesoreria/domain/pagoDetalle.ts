/**
 * Dominio puro del detalle de un pago (Tesorería).
 *
 * Un pago puede ser un cobro de cliente, un pago a proveedor (individual o en
 * lote) o un anticipo. Aquí viven los tipos y los cálculos sin red ni React:
 * a qué facturas se aplicó, cuánto se aplicó y cuánto queda pendiente.
 */

import Decimal from "decimal.js";
import { esPagoEfectivo } from "./conciliacionPago";
import type { EncabezadoPago, TipoPago } from "./libroPagos.tipos";

export type TipoPagoDetalle = TipoPago | "lote" | "lote_cobro" | "traspaso";

export interface PagoDetalleEncabezado extends EncabezadoPago {
  tipo: TipoPagoDetalle;
  estado: string | null;
  saldo_disponible: number | null;
  created_by: string | null;
}

export interface MovimientoConciliado {
  id: string;
  fecha: string;
  concepto: string | null;
  referencia: string | null;
  cargo: number;
  abono: number;
  saldo: number | null;
  estado_conciliacion: string | null;
  cuenta_bancaria_id: string | null;
  cuenta_alias: string | null;
  cuenta_banco: string | null;
  conciliado_por: string | null;
  conciliado_at: string | null;
}

export interface AplicacionPago {
  documento_id: string;
  documento_tipo: "cliente" | "proveedor";
  folio: string | null;
  folio_proveedor: string | null;
  embarque_id: string | null;
  moneda: string;
  monto_aplicado: number;
  total: number;
  pagado: number;
  /** NC aplicadas vigentes, convertidas a moneda de factura. */
  notas_credito_aplicadas?: number;
  fecha_aplicacion: string | null;
  pago_id: string | null;
}

export interface PagoDetalle {
  tipo: TipoPagoDetalle;
  pago: PagoDetalleEncabezado;
  movimiento: MovimientoConciliado | null;
  aplicaciones: AplicacionPago[];
}

/** Referencia mínima para pedir el detalle: tipo + id del pago. */
export interface RefPago {
  tipo: TipoPagoDetalle;
  id: string;
  /** Movimiento desde el que se abrió un traspaso; no cambia su origen. */
  movimientoId?: string;
}

export const TIPO_PAGO_DETALLE_LABELS: Record<TipoPagoDetalle, string> = {
  cobro: "Cobro de cliente",
  pago: "Pago a proveedor",
  lote: "Pago en lote a proveedor",
  lote_cobro: "Cobro en lote de cliente",
  anticipo: "Anticipo a proveedor",
  devolucion_anticipo: "Devolución de anticipo",
  traspaso: "Traspaso entre cuentas propias",
};

/** Columnas de `bbva_movimientos` que amarran el movimiento con un pago. */
export interface VinculosMovimiento {
  id?: string;
  traspaso_id?: string | null;
  pago_factura_id?: string | null;
  /** MNY-01: depósito de cliente que cubre varias facturas (cobro en lote). */
  pago_factura_lote_id?: string | null;
  pago_proveedor_id?: string | null;
  pago_proveedor_lote_id?: string | null;
  anticipo_proveedor_id?: string | null;
  abono?: number | null;
  cargo?: number | null;
}

/**
 * Resuelve qué pago está detrás de un movimiento bancario conciliado.
 * El lote gana sobre el pago individual: si el movimiento apunta a un lote,
 * el detalle debe mostrar todas las facturas del lote.
 */
export function refPagoDeMovimiento(mov: VinculosMovimiento | null | undefined): RefPago | null {
  if (!mov) return null;
  if (mov.traspaso_id) return { tipo: "traspaso", id: mov.traspaso_id, ...(mov.id ? { movimientoId: mov.id } : {}) };
  if (mov.pago_proveedor_lote_id) return { tipo: "lote", id: mov.pago_proveedor_lote_id };
  // MNY-01: antes se ignoraba y un depósito de varias facturas no abría detalle.
  if (mov.pago_factura_lote_id) return { tipo: "lote_cobro", id: mov.pago_factura_lote_id };
  if (mov.pago_factura_id) return { tipo: "cobro", id: mov.pago_factura_id };
  if (mov.pago_proveedor_id) return { tipo: "pago", id: mov.pago_proveedor_id };
  if (mov.anticipo_proveedor_id) return {
    tipo: (mov.abono ?? 0) > 0 && !(mov.cargo ?? 0) ? "devolucion_anticipo" : "anticipo",
    id: mov.anticipo_proveedor_id,
  };
  return null;
}

/** Saldo pendiente de la factura a la que se aplicó el pago (nunca negativo). */
export function saldoAplicacion(aplicacion: AplicacionPago): number {
  const saldo = new Decimal(aplicacion.total).minus(aplicacion.pagado)
    .minus(aplicacion.notas_credito_aplicadas ?? 0).toNumber();
  return saldo > 0 ? saldo : 0;
}

/** Suma de lo aplicado a facturas (en la moneda de cada factura). */
export function totalAplicado(aplicaciones: AplicacionPago[]): number {
  return aplicaciones.reduce((acc, a) => acc + a.monto_aplicado, 0);
}

/** Ruta al detalle del documento al que se aplicó el pago. */
export function rutaAplicacion(aplicacion: AplicacionPago): string {
  return aplicacion.documento_tipo === "cliente"
    ? `/facturacion/${aplicacion.documento_id}`
    : `/compras/facturas/${aplicacion.documento_id}`;
}

/** Resumen corto de las aplicaciones, para chips y columnas de tabla. */
export function resumenAplicaciones(aplicaciones: AplicacionPago[]): string {
  if (aplicaciones.length === 0) return "Sin aplicar";
  if (aplicaciones.length === 1) return aplicaciones[0].folio ?? "1 factura";
  return `${aplicaciones.length} facturas`;
}

/** Fila del libro de pagos: lo mínimo para pedir su detalle. */
export interface FilaLibroRef {
  tipo: "cobro" | "pago" | "anticipo" | "devolucion_anticipo";
  id: string;
  lote_id: string | null;
}

/**
 * Traduce una fila del libro maestro a la referencia del detalle.
 * Un pago (o cobro) que pertenece a un lote se abre como lote, para que el
 * panel muestre todas las facturas que cubrió esa transferencia.
 */
export function refPagoDeLibro(fila: FilaLibroRef): RefPago {
  if (fila.tipo === "pago" && fila.lote_id) return { tipo: "lote", id: fila.lote_id };
  // MNY-P2.1: el cobro de cliente en lote abría el pago individual (una sola
  // factura); ahora se promueve al lote de cobros.
  if (fila.tipo === "cobro" && fila.lote_id) return { tipo: "lote_cobro", id: fila.lote_id };
  return { tipo: fila.tipo, id: fila.id };
}

/** Los tipos que representan entradas: cobro de cliente o devolución de proveedor. */
export function esDineroRecibido(tipo: TipoPagoDetalle): boolean {
  return tipo === "cobro" || tipo === "lote_cobro" || tipo === "devolucion_anticipo";
}

/**
 * MNY-P2.2: un pago en efectivo no genera movimiento bancario por diseño, así
 * que la ausencia de movimiento NO es un pendiente de conciliación.
 */
export function esperaMovimientoBancario(metodoPago: string | null): boolean {
  return !esPagoEfectivo(metodoPago);
}
