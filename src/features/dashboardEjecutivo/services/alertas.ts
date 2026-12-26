/**
 * Reglas deterministas de alertas ejecutivas. Función pura, sin I/O.
 */
import type {
  AlertaEjecutiva,
  SnapshotEjecutivo,
} from "./types";
import type { FlujoProyectado } from "@/features/tesoreria/services";
import type { ResumenTesoreria } from "@/features/tesoreria/services";
import type { ResumenVsReal } from "@/features/presupuesto/services";
import { alertasValuacion, presupuestoIncompleto } from "./alertasValuacion";
import { completitudEjecutiva, sinVariacionesIncompletas } from "./completitud";
import { formatCurrency, formatPercent } from "@/lib/formatters";
import { presupuestoVsRealHref } from "@/features/presupuesto";

export interface AlertasInput {
  flujo: FlujoProyectado;
  tesoreria: ResumenTesoreria;
  presupuesto: ResumenVsReal;
  umbralCarteraVencida?: number;
}

const UMBRAL_CARTERA_DEFAULT = 50_000;

export function calcularAlertas(input: AlertasInput): AlertaEjecutiva[] {
  const alertas: AlertaEjecutiva[] = alertasValuacion(input);
  const umbral = input.umbralCarteraVencida ?? UMBRAL_CARTERA_DEFAULT;

  // Saldo bancario proyectado < 0 en próximas semanas
  const semanasNegativas = input.flujo.saldo_inicial_disponible
    ? input.flujo.semanas.filter((s) => s.saldo_proyectado_mxn < 0)
    : [];
  if (semanasNegativas.length > 0) {
    const primera = semanasNegativas[0];
    alertas.push({
      id: `flujo-negativo-${primera.semana_iso}`,
      severidad: "critica",
      titulo: "Saldo proyectado negativo",
      descripcion: `Semana ${primera.semana_iso}: saldo estimado ${formatCurrency(primera.saldo_proyectado_mxn, "MXN")}`,
      url: "/tesoreria/flujo",
    });
  }

  // B2 fix (v13.300.49): conteo sobre el universo completo de deudores
  // vencidos (`cartera_vencida_count`), no sobre el Top-5.
  const deudoresVencidosCount = input.tesoreria.cartera_vencida_count;
  if (deudoresVencidosCount > 0 && input.tesoreria.cartera_vencida_total_mxn >= umbral) {
    const top = input.tesoreria.top_deudores[0];
    alertas.push({
      id: "cartera-vencida-alta",
      severidad: "warning",
      titulo: `${deudoresVencidosCount} cliente(s) con cartera vencida`,
      descripcion: top
        ? `Top: ${top.nombre} (${formatCurrency(top.saldo, top.moneda)})`
        : "Ver detalle en Facturación",
      url: "/facturacion",
    });
  }

  // CxP vencidas — conteo sobre universo completo (B2 fix).
  const facturasVencidasCount = input.tesoreria.cxp_vencidas_count;
  if (facturasVencidasCount > 0) {
    const top = input.tesoreria.top_acreedores[0];
    alertas.push({
      id: "cxp-vencidas",
      severidad: "warning",
      titulo: `${facturasVencidasCount} factura${facturasVencidasCount === 1 ? "" : "s"} con pagos vencidos`,
      descripcion: top
        ? `Top: ${top.nombre} (${formatCurrency(top.saldo, top.moneda)})`
        : "Ver detalle en Compras",
      url: "/compras/facturas",
    });
  }

  // C2 fix (v13.300.49): consumir `categorias_en_exceso` y `top_exceso` que
  // ya calculó el servicio `fetchPresupuestoVsReal`, en vez de recalcular
  // el mismo filtro con lógica potencialmente desincronizada.
  const fueraDePresupuestoCount = input.presupuesto.categorias_en_exceso;
  const topExceso = input.presupuesto.top_exceso;
  if (!presupuestoIncompleto(input.presupuesto) && fueraDePresupuestoCount > 0 && topExceso.length > 0) {
    const peor = topExceso[0];
    const critico = fueraDePresupuestoCount >= 3 || peor.cumplimiento_pct >= 200;
    alertas.push({
      id: "presupuesto-exceso-categoria",
      severidad: critico ? "critica" : "warning",
      titulo:
        fueraDePresupuestoCount === 1
          ? `Categoría "${peor.categoria_nombre}" excedida`
          : `${fueraDePresupuestoCount} categorías excedidas`,
      descripcion: `Peor: ${peor.categoria_nombre} al ${formatPercent(peor.cumplimiento_pct, 0)}`,
      url: presupuestoVsRealHref(input.presupuesto.periodo),
    });
  }

  return alertas;
}

export function calcularKPIsEjecutivos(
  snapshot: Omit<SnapshotEjecutivo, "kpis" | "alertas" | "topDeudores" | "topAcreedores" | "generadoEn">,
  ingresosPrevios: number,
  eerrPrevio?: SnapshotEjecutivo["eerrPeriodo"],
): SnapshotEjecutivo["kpis"] {
  const eerr = snapshot.eerrPeriodo;
  const completitud = completitudEjecutiva(snapshot);
  const ingresos = eerr.totalIngresos.total;
  const utilidad = eerr.utilidad.total;
  const margen = ingresos !== 0 ? (utilidad / ingresos) * 100 : 0;

  // Fase I fix #2: `null` cuando el mes previo tiene ingresos = 0 — antes
  // devolvíamos `0` y la UI mostraba "Sin cambio" indistinguible de "no había
  // dato". Ahora `formatDelta` puede pintar "sin comparable previo".
  const ingresosDelta: number | null = ingresosPrevios > 0
    ? ((ingresos - ingresosPrevios) / ingresosPrevios) * 100
    : null;

  // Variación de utilidad y margen vs. mes anterior (Fase I).
  // Convención: `null` cuando el mes previo es 0 (evita `Infinity`) o negativo
  // (comparar contra pérdidas no aporta señal accionable en la UI).
  let utilidadDelta: number | null = null;
  let margenDelta: number | null = null;
  if (eerrPrevio) {
    const utilPrev = eerrPrevio.utilidad.total;
    const ingPrev = eerrPrevio.totalIngresos.total;
    if (utilPrev > 0) {
      utilidadDelta = ((utilidad - utilPrev) / utilPrev) * 100;
    }
    if (ingPrev > 0) {
      const margenPrev = (utilPrev / ingPrev) * 100;
      margenDelta = margen - margenPrev;
    }
  }

  // A1 fix (v13.300.49): `saldo_bancos_mxn` viene ya convertido a MXN
  // desde el servicio de tesorería (antes se sumaba `c.saldo` directo,
  // mezclando USD y MXN indistintamente).
  const saldoBancos = snapshot.tesoreria.saldo_bancos_mxn;

  // El total completo y el detalle usan la misma ventana explícita; Top-5
  // sólo limita la lista, nunca el importe ni el número de clientes.
  const carteraVencida = snapshot.vencimientos.cobranzaMayor30.total_mxn;
  const carteraVencidaCount = snapshot.vencimientos.cobranzaMayor30.count;
  const cxp7d = snapshot.vencimientos.cxpProximos7.total_mxn;

  const totalPresup = snapshot.presupuesto.total_presupuesto_mxn;
  const totalReal = snapshot.presupuesto.total_real_mxn;
  const cumplimiento = totalPresup > 0 ? (totalReal / totalPresup) * 100 : 0;

  // C2 fix (v13.300.49): usar el conteo ya calculado por el servicio.
  const categoriasEnExceso = snapshot.presupuesto.categorias_en_exceso;

  // Current balances/EERR cannot certify historical net credit activity or available cash.
  // Retain nullable fields for compatibility, never fall back to the old formulas.
  return sinVariacionesIncompletas({
    ...completitud,
    ingresos_mxn: ingresos,
    ingresos_delta_pct: ingresosDelta,
    utilidad_mxn: utilidad,
    utilidad_delta_pct: utilidadDelta,
    margen_pct: margen,
    margen_delta_puntos: margenDelta,
    saldo_bancos_mxn: saldoBancos,
    cartera_vencida_mxn: carteraVencida,
    cartera_vencida_count: carteraVencidaCount,
    cxp_7dias_mxn: cxp7d,
    cumplimiento_presupuesto_pct: cumplimiento,
    categorias_en_exceso: categoriasEnExceso,
    dso_dias: null,
    dpo_dias: null,
    runway_meses: null,
  }, eerr, eerrPrevio);
}
