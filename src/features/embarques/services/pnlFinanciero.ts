/**
 * Wrapper de la RPC `pnl_financiero_embarque` que devuelve el P&L real
 * (Presupuestado vs. Real) de un embarque, en MXN.
 */
import type { PnlPorConcepto, PnlCoberturaSeguros, PnlDocumentacionCostos, PnlEmbarque } from "../domain/pnlTipos";
export type { PnlTotalesVenta, PnlTotalesCosto, PnlPorConcepto, PnlPorProveedor, PnlCoberturaSeguros, PnlDocumentacionCostos, PnlDocumentacionIngresos, PnlEmbarque } from "../domain/pnlTipos";
import { supabase } from "@/integrations/supabase/client";
import { normalizarCobertura, normalizarDocumentacion, normalizarIngresos, ingresosVerificados } from "./pnlFinanciero.diagnosticos";

/**
 * P2-5 (R5): la RPC emite `presupuestada_mxn` (femenino) en `por_concepto` de
 * ingresos y `presupuestado_mxn` en costos. El front lee un único nombre, por lo
 * que normalizamos aquí; antes el desglose de ingresos mostraba 0 y no cuadraba
 * con el KPI "Venta real · Presup." del encabezado.
 */
function normalizarConceptos(rows: unknown): PnlPorConcepto[] {
  if (!Array.isArray(rows)) return [];
  return rows.map((r) => {
    const row = (r ?? {}) as Record<string, unknown>;
    const presup = numeroFinito(Number(row.presupuestado_mxn ?? row.presupuestada_mxn ?? 0)) ?? 0;
    const real = numeroFinito(row.real_mxn);
    return {
      concepto: String(row.concepto ?? "(sin concepto)"),
      presupuestado_mxn: presup,
      real_mxn: real,
      desviacion_mxn: real === null ? null : numeroFinito(real - presup),
    };
  });
}

function numeroFinito(raw: unknown): number | null {
  return typeof raw === "number" && Number.isFinite(raw) ? raw : null;
}

function normalizarTotales(raw: Partial<PnlEmbarque>) {
  return {
    venta: { presupuestada_mxn: numeroFinito(raw.venta?.presupuestada_mxn) ?? 0,
      real_mxn: numeroFinito(raw.venta?.real_mxn), pdte_cobro_mxn: numeroFinito(raw.venta?.pdte_cobro_mxn) },
    costo: { presupuestado_mxn: numeroFinito(raw.costo?.presupuestado_mxn) ?? 0,
      real_mxn: numeroFinito(raw.costo?.real_mxn), pdte_pago_mxn: numeroFinito(raw.costo?.pdte_pago_mxn) ?? 0 },
  };
}

function costosVerificados(estado: unknown, real: number | null,
  seguros: PnlCoberturaSeguros | null, documentacion: PnlDocumentacionCostos | null): boolean {
  return estado === "completo" && real !== null && seguros !== null && seguros.inconsistentes === 0
    && documentacion !== null && documentacion.sin_documentar === 0;
}

function normalizarEstadoFinanciero(raw: Partial<PnlEmbarque>, totales: Pick<PnlEmbarque, "venta" | "costo">):
Pick<PnlEmbarque, "estado_costos" | "estado_ingresos" | "ingresos_documentacion" | "utilidad_mxn"
  | "margen_real_pct" | "seguros_cobertura" | "costos_documentacion"> {
  const ingresos = normalizarIngresos(raw.ingresos_documentacion);
  const seguros = normalizarCobertura(raw.seguros_cobertura);
  const documentacion = normalizarDocumentacion(raw.costos_documentacion);
  const ventaReal = totales.venta.real_mxn;
  const costoReal = totales.costo.real_mxn;
  const ingresosCompletos = raw.estado_ingresos === "completo" && ingresosVerificados(ingresos) && ventaReal !== null;
  const costosCompletos = costosVerificados(raw.estado_costos, costoReal, seguros, documentacion);
  const utilidad = ingresosCompletos && costosCompletos ? numeroFinito(raw.utilidad_mxn) : null;
  return {
    estado_costos: costosCompletos ? "completo" : "incompleto",
    estado_ingresos: ingresosCompletos ? "completo" : "incompleto",
    ingresos_documentacion: ingresos,
    utilidad_mxn: utilidad,
    margen_real_pct: utilidad !== null && ventaReal !== null && ventaReal > 0 ? numeroFinito(raw.margen_real_pct) : null,
    seguros_cobertura: seguros,
    costos_documentacion: documentacion,
  };
}

export async function fetchPnlEmbarque(embarqueId: string): Promise<PnlEmbarque> {
  const { data, error } = await supabase.rpc("pnl_financiero_embarque", {
    _embarque_id: embarqueId,
  });
  if (error) throw error;
  // SAFE-CAST: RPC `pnl_financiero_embarque` retorna JSON con el shape PnlEmbarque
  // garantizado por la función Postgres (ver migración pnl_financiero_embarque.sql).
  // 13.308.6: defaults defensivos — la RPC puede devolver null en arrays cuando el
  // embarque no tiene conceptos/proveedores. Sentry JAVASCRIPT-REACT-3C.
  const raw = (data ?? {}) as Partial<PnlEmbarque>;
  const totales = normalizarTotales(raw);
  return {
    embarque_id: raw.embarque_id ?? embarqueId,
    ...normalizarEstadoFinanciero(raw, totales),
    notas_credito_sin_base: raw.notas_credito_sin_base ?? 0,
    costo_sin_asignar_mxn: raw.costo_sin_asignar_mxn ?? 0,
    facturas_sobreasignadas: raw.facturas_sobreasignadas ?? 0,
    costo_sobreasignado_mxn: raw.costo_sobreasignado_mxn ?? 0,
    tipo_cambio_usd: raw.tipo_cambio_usd ?? 0,
    tipo_cambio_eur: raw.tipo_cambio_eur ?? 0,
    ...totales,
    por_concepto: normalizarConceptos(raw.por_concepto),
    por_concepto_costo: normalizarConceptos(raw.por_concepto_costo),
    por_proveedor: Array.isArray(raw.por_proveedor) ? raw.por_proveedor : [],
  };
}
