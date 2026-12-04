import { calcularMargen, calcularUtilidad, roundMoney } from "@/lib/financial/financialUtils";
import { calcularAlertasPnl } from "./pnlAlertas";
import type { PnlEmbarque } from "./pnlTipos";

function deltaPnl(real: number, presupuesto: number) {
  const abs = real - presupuesto;
  return { abs, pct: presupuesto > 0 ? (abs / presupuesto) * 100 : 0 };
}

export function proyectarPnl(data: PnlEmbarque, estadoEmbarque?: string | null) {
  const ventaReal = data.venta.real_mxn !== null && Number.isFinite(data.venta.real_mxn)
    ? roundMoney(data.venta.real_mxn) : null;
  const costoReal = data.costo.real_mxn !== null && Number.isFinite(data.costo.real_mxn)
    ? roundMoney(data.costo.real_mxn) : null;
  const ventaPresup = roundMoney(data.venta.presupuestada_mxn);
  const costoPresup = roundMoney(data.costo.presupuestado_mxn);
  const utilidadPresup = calcularUtilidad(ventaPresup, costoPresup);
  const margenPresup = ventaPresup > 0 ? calcularMargen(ventaPresup, costoPresup) : 0;


  const costos = evaluarCostos(data, costoReal !== null);
  const ventas = evaluarVentas(data, ventaReal !== null);
  const { costosIncompletos } = costos;
  const { ingresosIncompletos, actividadIngresos } = ventas;
  const dVenta = deltaPnl(ventaReal ?? 0, ventaPresup);
  const dCosto = deltaPnl(costoReal ?? 0, costoPresup);
  const { utilidadReal, margenReal, alertaSobrecosto, alertaVenta, alertaMargen, sinActividadReal } =
    calcularAlertasPnl({
      ventaReal, costoReal, ventaPresup, costoPresup, deltaCostoPct: dCosto.pct, estadoEmbarque, costosIncompletos,
      ingresosIncompletos, actividadIngresos,
    });
  const dUtilidad = deltaPnl(utilidadReal ?? 0, utilidadPresup);

  return {
    ventaReal, costoReal, ventaPresup, costoPresup, utilidadPresup, margenPresup,
    ...costos, ...ventas,
    dVenta, dCosto, utilidadReal, margenReal, alertaSobrecosto, alertaVenta, alertaMargen,
    sinActividadReal, dUtilidad,
  };
}

function evaluarCostos(data: PnlEmbarque, hayCosto: boolean) {
  const coberturaNoEvaluada = data.seguros_cobertura?.evaluada !== true;
  const segurosInconsistentes = data.seguros_cobertura?.inconsistentes ?? 0;
  const documentacionNoEvaluada = data.costos_documentacion?.evaluada !== true;
  const conceptosSinDocumentar = data.costos_documentacion?.sin_documentar ?? 0;
  const costosIncompletos = data.estado_costos === "incompleto" || !hayCosto
    || coberturaNoEvaluada || segurosInconsistentes > 0
    || documentacionNoEvaluada || conceptosSinDocumentar > 0;
  return { coberturaNoEvaluada, segurosInconsistentes, documentacionNoEvaluada, conceptosSinDocumentar, costosIncompletos };
}

function evaluarVentas(data: PnlEmbarque, hayVenta: boolean) {
  const ingresos = data.ingresos_documentacion;
  const ingresosNoEvaluados = ingresos?.evaluada !== true;
  const diferencias = [
    ingresos?.notas_credito_sin_base,
    ingresos?.notas_credito_sin_valoracion,
    ingresos?.facturas_sin_valoracion,
    ingresos?.repartos_provisionales,
    ingresos?.desbordamientos,
  ];
  const ingresosIncompletos = data.estado_ingresos !== "completo" || ingresosNoEvaluados || !hayVenta
    || diferencias.some((monto) => (monto ?? 0) > 0);
  const actividadIngresos = tieneDocumentos(ingresos);
  return { ingresos, ingresosNoEvaluados, ingresosIncompletos, actividadIngresos };
}

function tieneDocumentos(ingresos: PnlEmbarque["ingresos_documentacion"]) {
  return Boolean(ingresos && (ingresos.facturas > 0 || ingresos.notas_credito_activas > 0));
}
