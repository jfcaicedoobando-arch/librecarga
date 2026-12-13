/**
 * Validaciones puras del pago a proveedor (montos, IVA y totales).
 *
 * Objetivo: que nada incoherente llegue a la BD. Se separan dos niveles:
 *  - `error`: bloquea el guardado (primer error encontrado).
 *  - `avisos`: incoherencias informativas que no bloquean (p. ej. IVA raro).
 *
 * Módulo puro (sin Supabase) para poder cubrirlo con pruebas unitarias.
 * Las reglas individuales y los avisos viven en archivos hermanos.
 */
import {
  validarMonto,
  validarFechas,
  validarTipoCambio,
  validarCuenta,
  validarDiferenciaCambiaria,
} from "./pagoProveedorReglas";
import { saldoProveedorLiquidado } from "./estadoFacturaProveedor";
import { calcularAvisosPago } from "./pagoProveedorAvisos";

export { calcularAvisosPago } from "./pagoProveedorAvisos";
export { TC_MAX, descuadreTotalesFactura, saldoDisponiblePago, tieneMasDeDosDecimales } from "../domain/pagoProveedorPrimitivos";
export type { CuentaPagoInfo, FacturaPagoInfo, ValidarPagoInput, ResultadoValidacionPago } from "../domain/pagoProveedorPrimitivos";
import { saldoDisponiblePago, type ResultadoValidacionPago, type ValidarPagoInput } from "../domain/pagoProveedorPrimitivos";

const TOLERANCIA = 0.01;
/** Errores que bloquean el guardado, en orden de prioridad. */
export function validarPagoProveedor(a: ValidarPagoInput): ResultadoValidacionPago {
  const avisos = calcularAvisosPago(a);
  const factura = a.factura;
  if (!factura) return { error: "Factura no disponible", avisos };
  if (factura.estado_aprobacion !== "aprobada") {
    return { error: "La factura debe estar aprobada antes de registrar pagos", avisos };
  }
  const disponible = saldoDisponiblePago(a);
  if (disponible <= 0) {
    return { error: "La factura no tiene saldo pendiente", avisos };
  }
  // EC-12: un residuo de redondeo (≤ $0.01) ya no es pagable con el flujo
  // normal (el prefill y el guard de BD operan a centavos) y dejaba la
  // factura eternamente abierta en aging. Se bloquea el pago y se dirige al
  // cierre explícito existente ("Cerrar sin pago" en el detalle), que marca
  // la factura como pagada con motivo de ajuste.
  if (saldoProveedorLiquidado(disponible, factura.total - disponible)) {
    return {
      error:
        "La factura sólo tiene un residuo de redondeo (≤ $0.01). " +
        "Ciérrala con «Cerrar sin pago» desde el detalle para marcarla como pagada.",
      avisos,
    };
  }
  const errorMonto = validarMonto(a);
  if (errorMonto !== null) return { error: errorMonto, avisos, campoError: "monto" };
  const errorFecha = validarFechas(a);
  if (errorFecha !== null) return { error: errorFecha, avisos, campoError: "fecha" };

  const error =
    validarTipoCambio(a, factura) ??
    validarCuenta(a) ??
    validarDiferenciaCambiaria(a);
  if (error === null && a.montoEnMonedaFactura > disponible + TOLERANCIA) {
    return { error: `El monto excede el saldo pendiente (${factura.moneda})`, avisos, campoError: "monto" };
  }
  return { error, avisos };
}
