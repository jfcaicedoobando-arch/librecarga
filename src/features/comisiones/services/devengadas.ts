/**
 * Servicio de comisiones devengadas: lectura + KPIs por organización.
 */
import Decimal from "decimal.js";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { ymMx } from "@/lib/date/mx";
import { leerTodasLasPaginas } from "@/lib/supabase/paginado";
import { buildNombreVendedoraMap, aplicarFiltros } from "./devengadas.helpers";
import { cobroSinEmbarqueMxn, comisionSinEmbarque, type PagoCobrado } from "../domain/cobroSinEmbarque";

export type ComisionDevengadaRow = Tables<"comisiones_devengadas">;
export type EstadoComision = ComisionDevengadaRow["estado"];

export interface ComisionDevengada {
  id: string;
  organization_id: string;
  pago_factura_id: string;
  embarque_id: string | null;
  factura_id: string;
  vendedora_id: string | null;
  vendedora_nombre: string | null;
  factura_numero: string | null;
  cliente_nombre: string | null;
  expediente: string | null;
  monto_cobrado_mxn: number | null;
  utilidad_prorrateada_mxn: number;
  porcentaje_aplicado: number;
  comision_mxn: number;
  estado: EstadoComision;
  liquidacion_id: string | null;
  nota: string | null;
  created_at: string;
}

export interface FetchComisionesFiltros {
  vendedora_id?: string | "todas";
  periodo?: string;
  estado?: EstadoComision | "todos";
}

type Joined = ComisionDevengadaRow & {
  facturas: { numero: string; cliente_nombre: string; expediente: string | null; moneda: string } | null;
  pago: PagoCobrado | null;
};

/** Fila mínima para KPIs: sólo lo que `calcularKPIsComisiones` necesita. */
export type ComisionKpiRow = Pick<ComisionDevengada, "created_at" | "estado" | "comision_mxn">;

/**
 * Ronda YAGNI · defecto 3: los KPIs se calculan sobre una lectura ligera
 * (3 columnas) y COMPLETA por páginas. Se omiten `periodo` y `estado` (se
 * conserva `vendedora_id`) para que `pendiente_liquidar_mxn` y
 * `por_recuperar_mxn` acumulen todos los periodos y estados, mientras
 * `calcularKPIsComisiones` acota `devengado_mes_mxn` al periodo consultado.
 */
export async function fetchComisionesKpiRows(
  filtros: FetchComisionesFiltros = {},
): Promise<ComisionKpiRow[]> {
  const filas = await leerTodasLasPaginas<{
    created_at: string; estado: EstadoComision; comision_mxn: number | string;
  }>("comisiones.kpis", (desde, hasta) =>
    aplicarFiltros(
      supabase
        .from("comisiones_devengadas")
        .select("created_at, estado, comision_mxn")
        .is("deleted_at", null),
      { vendedora_id: filtros.vendedora_id },
    )
      .order("created_at", { ascending: false })
      .order("id", { ascending: true })
      .range(desde, hasta),
  );
  return filas.map((r) => ({
    created_at: r.created_at,
    estado: r.estado,
    comision_mxn: Number(r.comision_mxn),
  }));
}

export async function fetchComisionesDevengadas(
  filtros: FetchComisionesFiltros = {},
): Promise<ComisionDevengada[]> {
  const crudasRaw = await leerTodasLasPaginas("comisiones.devengadas", (desde, hasta) =>
    aplicarFiltros(supabase
      .from("comisiones_devengadas")
      .select(`
      id, organization_id, pago_factura_id, embarque_id, factura_id, vendedora_id,
      monto_cobrado_mxn, utilidad_prorrateada_mxn, porcentaje_aplicado,
      comision_mxn, estado, liquidacion_id, nota, created_at,
      facturas:factura_id ( numero, cliente_nombre, expediente, moneda ),
      pago:pago_factura_id ( monto, moneda, monto_aplicado_factura, deleted_at, estado_rep )
    `)
      .is("deleted_at", null), filtros)
      .order("created_at", { ascending: false })
      .order("id", { ascending: true })
      .range(desde, hasta),
  );
  // SAFE-CAST: el embed de facturas de PostgREST se normaliza en Joined.
  const crudas = crudasRaw as unknown as Joined[];
  const nombres = await buildNombreVendedoraMap(
    crudas.map((r) => r.vendedora_id).filter((id): id is string => !!id),
  );

  const rows = crudas.map((r): ComisionDevengada => ({
    id: r.id,
    organization_id: r.organization_id,
    pago_factura_id: r.pago_factura_id,
    embarque_id: r.embarque_id,
    factura_id: r.factura_id,
    vendedora_id: r.vendedora_id,
    vendedora_nombre: r.vendedora_id ? (nombres[r.vendedora_id] ?? null) : null,
    factura_numero: r.facturas?.numero ?? null,
    cliente_nombre: r.facturas?.cliente_nombre ?? null,
    expediente: r.facturas?.expediente?.trim() || null,
    monto_cobrado_mxn: comisionSinEmbarque(r)
      ? cobroSinEmbarqueMxn(r.pago, r.facturas?.moneda)
      : Number(r.monto_cobrado_mxn),
    utilidad_prorrateada_mxn: Number(r.utilidad_prorrateada_mxn),
    porcentaje_aplicado: Number(r.porcentaje_aplicado),
    comision_mxn: Number(r.comision_mxn),
    estado: r.estado,
    liquidacion_id: r.liquidacion_id,
    nota: comisionSinEmbarque(r) ? "Sin embarque asociado: comisión no calculada" : r.nota,
    created_at: r.created_at,
  }));

  const filtradas = filtros.periodo
    // A11: el periodo se compara en zona CDMX; `.slice(0,7)` usaba el mes UTC
    // y entre 18:00–23:59 CDMX clasificaba la comisión en el mes equivocado.
    ? rows.filter((r) => ymMx(new Date(r.created_at)) === filtros.periodo)
    : rows;

  const canceladasVistas = new Set<string>();
  return filtradas.filter((r) => {
    if (r.estado !== "Cancelada") return true;
    const key = [
      r.factura_id,
      r.vendedora_id ?? "",
      r.monto_cobrado_mxn ?? "null",
      r.comision_mxn,
      r.nota ?? "",
    ].join("|");
    if (canceladasVistas.has(key)) return false;
    canceladasVistas.add(key);
    return true;
  });
}

export interface KPIsComisiones {
  devengado_mes_mxn: number;
  pendiente_liquidar_mxn: number;
  liquidado_mes_mxn: number;
  /** Comisiones ya pagadas cuyo respaldo se canceló/acreditó: deuda a recuperar. */
  por_recuperar_mxn: number;
}

/**
 * Auditoría 2026-08-28:
 * - Hallazgo 6: el "devengado del mes" debe medirse contra el periodo que el
 *   usuario está consultando, no contra el mes de hoy (al ver un mes pasado el
 *   KPI daba 0).
 * - Hallazgo 1: se expone `por_recuperar_mxn` para que la deuda por comisiones
 *   pagadas de más deje de ser invisible.
 */
export function calcularKPIsComisiones(
  items: ComisionKpiRow[],
  periodo?: string,
): KPIsComisiones {
  const mesRef = periodo || ymMx();
  let dev = new Decimal(0);
  let pend = new Decimal(0);
  let liq = new Decimal(0);
  let porRecuperar = new Decimal(0);
  for (const it of items) {
    const mes = ymMx(new Date(it.created_at));
    const monto = Number.isFinite(it.comision_mxn) ? it.comision_mxn : 0;
    if (mes === mesRef && it.estado !== "Cancelada") dev = dev.plus(monto);
    if (it.estado === "Devengada") pend = pend.plus(monto);
    if (it.estado === "Liquidada" && mes === mesRef) liq = liq.plus(monto);
    if (it.estado === "Por recuperar") porRecuperar = porRecuperar.plus(monto);
  }
  return {
    devengado_mes_mxn: dev.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber(),
    pendiente_liquidar_mxn: pend.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber(),
    liquidado_mes_mxn: liq.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber(),
    por_recuperar_mxn: porRecuperar.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber(),
  };
}
