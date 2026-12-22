/**
 * Servicio de Cobranza (CxC – Sprint 1).
 *
 * Lista facturas activas (no canceladas, no soft-deleted) y calcula el saldo
 * pendiente como:
 *
 *   saldo = total − Σ(pagos_factura.monto_aplicado_factura)
 *                 − Σ(notas_credito.monto WHERE estado='Aplicada')
 *
 * La RPC calcula la cartera. Si llena una página, verificar el total y
 * recuperar todas las filas antes de publicar un importe.
 */
import { supabase } from "@/integrations/supabase/client";
import type { Database, Tables } from "@/integrations/supabase/types";
import { CAP_POSTGREST, CAP_REPORTE_AMPLIO } from "@/constants/queryCaps";
import { ResultadoTruncadoError } from "@/lib/supabase/assertNotTruncated";
import { captureAuthOperationScope } from "@/lib/auth/authOperationScope";
import { kpisCobranzaSchema, type KpisCobranzaRemotos } from "./cobranzaWire";
export type { KpisCobranzaRemotos } from "./cobranzaWire";
import { escapeIlike } from "@/lib/search/ilike";
import { conAbortSignal } from "@/lib/supabase/paginadoPorClave";

// Re-export de agregados puros (extraídos a `cobranzaAggregates.ts` en 12.61.18).
export {
  agruparSaldosPorMoneda,
  calcularKPIs,
  
  
} from "./cobranzaAggregates";

type FacturaRow = Tables<"facturas">;

export type EstatusCobranza = "Vigente" | "Por vencer" | "Vencida" | "Pagada" | "Sin saldo";

export interface FacturaCobranza {
  id: string;
  numero: string;
  cliente_id: string;
  cliente_nombre: string;
  expediente: string;
  moneda: FacturaRow["moneda"];
  total: number;
  pagado: number;
  notas_credito_aplicadas: number;
  saldo: number;
  fecha_emision: string;
  fecha_vencimiento: string;
  dias_vencido: number;
  estatus_cobranza: EstatusCobranza;
  estado_factura: FacturaRow["estado"];
  tipo_cambio: number;
}

export interface FetchCobranzaFilters {
  search?: string;
  cliente_id?: string;
  moneda?: FacturaRow["moneda"] | "todas";
  estatus?: EstatusCobranza | "todos";
}

/**
 * FIX C3c (S6-02): KPIs de cartera agregados en SQL sobre el UNIVERSO completo
 * de facturas activas. Usar en las tarjetas de totales;
 * `calcularKPIs(rows)` queda solo para agregados de la página cargada.
 */
export async function fetchCobranzaKpis(
  filtros: FetchCobranzaFilters = {},
  signal?: AbortSignal,
): Promise<KpisCobranzaRemotos> {
  signal?.throwIfAborted();
  const { data, error } = await conAbortSignal(supabase.rpc("cobranza_agregados", {
    p_cliente_id: filtros.cliente_id ?? undefined,
    p_moneda: filtros.moneda && filtros.moneda !== "todas" ? filtros.moneda : undefined,
  }), signal);
  signal?.throwIfAborted();
  if (error) throw error;
  return kpisCobranzaSchema.parse(data);
}


type Listado = Database["public"]["Functions"]["cobranza_listado"];

function consultaCartera(params: Listado["Args"]) {
  return supabase.rpc("cobranza_listado", { ...params, p_limit: CAP_REPORTE_AMPLIO }, { count: "exact" })
    .order("fecha_vencimiento", { nullsFirst: false }).order("id");
}

// La RPC limita a 5,000 antes de que PostgREST aplique el rango. En ese
// límite ni el conteo exacto puede demostrar que se leyó toda la cartera.
async function carteraAmplia(params: Listado["Args"], signal?: AbortSignal) {
  const scope = captureAuthOperationScope();
  const ids = new Set<string>();
  const rows: Listado["Returns"] = [];
  let total: number | undefined;
  do {
    const page = consultaCartera(params).range(rows.length, rows.length + CAP_POSTGREST - 1);
    const { data, error, count } = await conAbortSignal(page, signal);
    signal?.throwIfAborted();
    scope.assertCurrent();
    if (error) throw error;
    if (count == null || count >= CAP_REPORTE_AMPLIO) {
      throw new ResultadoTruncadoError("facturacion.fetchCobranza", count ?? CAP_POSTGREST);
    }
    total ??= count;
    if (count < CAP_POSTGREST || count !== total || data?.length !== Math.min(CAP_POSTGREST, total - rows.length)) {
      throw new Error("La cartera cambió durante la consulta. Vuelve a cargarla.");
    }
    for (const row of data) {
      if (ids.has(row.id)) throw new Error("La cartera cambió durante la consulta. Vuelve a cargarla.");
      ids.add(row.id);
      rows.push(row);
    }
  } while (rows.length < total);
  return rows;
}

/**
 * B.5 — El filtrado por estatus vive en la BD (`cobranza_listado`), no en el
 * navegador. Antes se traían 2000 filas y se filtraba en memoria: con cartera
 * grande el corte de 2000 dejaba fuera facturas vencidas y el listado no
 * cuadraba con los KPIs. La RPC aplica el mismo canon de vencimiento.
 */
export async function fetchCobranza(filtros: FetchCobranzaFilters = {}, signal?: AbortSignal): Promise<FacturaCobranza[]> {
  signal?.throwIfAborted();
  const scope = captureAuthOperationScope();
  const params = {
    p_cliente_id: filtros.cliente_id ?? undefined,
    p_moneda: filtros.moneda && filtros.moneda !== "todas" ? filtros.moneda : undefined,
    p_estatus: filtros.estatus && filtros.estatus !== "todos" ? filtros.estatus : undefined,
    // Ola v16 (4): `cobranza_listado` arma el patrón `%term%`; sin escapar,
    // un `%` o `_` tecleado por el usuario actuaba como comodín y traía
    // facturas que no coinciden. Se envía el término como literal.
    p_search: filtros.search ? escapeIlike(filtros.search) : undefined,
    p_limit: CAP_POSTGREST,
  };
  const { data, error } = await conAbortSignal(supabase.rpc("cobranza_listado", params), signal);
  signal?.throwIfAborted();
  scope.assertCurrent();
  if (error) throw error;
  const completas = data && data.length >= CAP_POSTGREST ? await carteraAmplia(params, signal) : data;

  // SAFE-CAST: la RPC devuelve `moneda`/`estado` como text; el dominio los tipa
  // con los enums de la tabla `facturas`, que son exactamente esos valores.
  return (completas ?? []).map((f): FacturaCobranza => ({
    id: f.id,
    numero: f.numero,
    cliente_id: f.cliente_id,
    cliente_nombre: f.cliente_nombre,
    expediente: f.expediente,
    moneda: f.moneda as FacturaRow["moneda"],
    total: Number(f.total),
    pagado: Number(f.pagado),
    notas_credito_aplicadas: Number(f.notas_credito_aplicadas),
    saldo: Number(f.saldo),
    fecha_emision: f.fecha_emision,
    fecha_vencimiento: f.fecha_vencimiento,
    // Signo importa: negativo = faltan N días, 0 = vence hoy, positivo = vencida.
    dias_vencido: Number(f.dias_vencido),
    estatus_cobranza: f.estatus_cobranza as EstatusCobranza,
    estado_factura: f.estado_factura as FacturaRow["estado"],
    tipo_cambio: Number(f.tipo_cambio),
  }));
}


