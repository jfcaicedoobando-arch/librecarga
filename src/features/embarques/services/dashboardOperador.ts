/**
 * Capa de datos para el dashboard del rol Operador.
 * Aísla las queries a Supabase para que el hook `useDashboardOperador`
 * no importe directamente `@/integrations/supabase/client` (regla de capas).
 *
 * Reglas de negocio (v13.214.4):
 * - Filtrar embarques por `operador = email del usuario`.
 * - "Sin tracking reciente": SOLO embarques `En Tránsito` (una vez que arriban
 *   ya no requiere actualizar ETA, así que se excluyen `Arribo` y `En Aduana`).
 *     · más de 7 días sin un evento manual nuevo, o
 *     · faltan ≤ 2 días para la ETA y el último evento es anterior a (ETA − 2 días).
 *
 * Fuente del "último evento": `eventos_embarque` (eventos manuales),
 * no `tracking_externo` (legacy reservada para integraciones automáticas).
 */
import { supabase } from "@/integrations/supabase/client";
import { leerTodasLasPaginas } from "@/lib/supabase/paginado";
import { fetchInChunks } from "@/lib/supabase/chunkedIn";
import { ESTADOS_ACTIVOS } from "@/features/embarques/constants/embarqueConstants";
import { diffDiasCalendario } from "@/lib/date/dateOnly";
import { mxLocalToUtcIso } from "@/lib/date/mx";

export interface OperadorEmbarqueLite {
  id: string;
  expediente: string | null;
  cliente_nombre: string;
  estado: string;
  eta: string | null;
}

export interface DocsFaltantesItem extends OperadorEmbarqueLite {
  pendientes: number;
}

export interface SinTrackingItem extends OperadorEmbarqueLite {
  diasSinUpdate: number | null;
  /** True si está dentro de los 2 días previos a la ETA (alerta de "pre-arribo"). */
  proximoArribo: boolean;
}

const DIAS_TRACKING_ESTANCADO = 7;
const DIAS_PRE_ARRIBO = 2;
const DAY_MS = 86_400_000;

function embarquesOperador(email: string, estados: readonly (typeof ESTADOS_ACTIVOS)[number][]) {
  return leerTodasLasPaginas("operador.embarques", (desde, hasta) =>
    supabase.from("embarques").select("id, expediente, cliente_nombre, estado, eta")
      .eq("operador", email).in("estado", estados).is("deleted_at", null)
      .order("id").range(desde, hasta), { lote: 200 });
}

export async function fetchDocsFaltantesOperador(email: string): Promise<DocsFaltantesItem[]> {
  const embarques = await embarquesOperador(email, ESTADOS_ACTIVOS);
  const docs = await fetchInChunks(embarques.map((e) => e.id), (ids) =>
    leerTodasLasPaginas("operador.documentos", (desde, hasta) =>
      supabase.from("documentos_embarque").select("embarque_id, estado")
        .in("embarque_id", ids).is("deleted_at", null).eq("estado", "Pendiente")
        .order("id").range(desde, hasta)));
  const conteo = new Map<string, number>();
  for (const d of docs) {
    conteo.set(d.embarque_id, (conteo.get(d.embarque_id) ?? 0) + 1);
  }
  return embarques
    .filter((e) => (conteo.get(e.id) ?? 0) > 0)
    .map((e) => ({
      id: e.id,
      expediente: e.expediente,
      cliente_nombre: e.cliente_nombre ?? "",
      estado: e.estado,
      eta: e.eta,
      pendientes: conteo.get(e.id) ?? 0,
    }))
    .sort((a, b) => b.pendientes - a.pendientes);
}

export async function fetchSinTrackingOperador(email: string): Promise<SinTrackingItem[]> {
  // PostgREST aplica el límite por embarque. La relación izquierda conserva los que no tienen hitos.
  const embarques = await leerTodasLasPaginas("operador.eventosTracking", (desde, hasta) =>
    supabase.from("embarques")
      .select("id, expediente, cliente_nombre, estado, eta, eventos_embarque!eventos_embarque_embarque_id_fkey(fecha)")
      .eq("operador", email).eq("estado", "En Tránsito").is("deleted_at", null)
      .is("eventos_embarque.deleted_at", null)
      .order("fecha", { referencedTable: "eventos_embarque", ascending: false, nullsFirst: false })
      .limit(1, { referencedTable: "eventos_embarque" })
      .order("id").range(desde, hasta), { lote: 200 });
  const ahoraDate = new Date();
  return embarques
    .map((e): SinTrackingItem => {
      const last = e.eventos_embarque[0]?.fecha ?? null;
      const dias = last ? diffDiasCalendario(last, ahoraDate) : null;
      const diasHastaEta = e.eta ? diffDiasCalendario(ahoraDate, e.eta) : null;
      const etaUtc = e.eta ? mxLocalToUtcIso(`${e.eta.slice(0, 10)}T00:00`) : null;
      const etaInstante = etaUtc ? new Date(etaUtc).getTime() : Number.NaN;
      const lastBeforePreArrival = last && e.eta && Number.isFinite(etaInstante)
        ? new Date(last).getTime() < etaInstante - DIAS_PRE_ARRIBO * DAY_MS
        : true;
      const proximoArribo =
        diasHastaEta !== null && diasHastaEta <= DIAS_PRE_ARRIBO && diasHastaEta >= 0 && lastBeforePreArrival;
      return {
        id: e.id,
        expediente: e.expediente,
        cliente_nombre: e.cliente_nombre ?? "",
        estado: e.estado,
        eta: e.eta,
        diasSinUpdate: dias,
        proximoArribo,
      };
    })
    .filter((e) => e.diasSinUpdate === null || e.diasSinUpdate >= DIAS_TRACKING_ESTANCADO || e.proximoArribo)
    .sort((a, b) => {
      if (a.proximoArribo !== b.proximoArribo) return a.proximoArribo ? -1 : 1;
      return (b.diasSinUpdate ?? 999) - (a.diasSinUpdate ?? 999);
    });
}
