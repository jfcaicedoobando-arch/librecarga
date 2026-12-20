import { countInChunks } from "@/lib/supabase/chunkedIn";
import { supabase } from "@/integrations/supabase/client";
import { leerTodasLasPaginas } from "@/lib/supabase/paginado";
import { unwrap, unwrapOr } from "@/lib/supabase/response";
import {
  PORTAL_EMBARQUE_LIST_COLUMNS,
  PORTAL_EMBARQUE_DETAIL_COLUMNS,
  PORTAL_EVENTO_COLUMNS,
  PORTAL_DOCUMENTO_COLUMNS,
  PORTAL_COTIZACION_LIST_COLUMNS,
  PORTAL_COTIZACION_DETAIL_COLUMNS,
} from "./columns";
import { PORTAL_LIST_MAX, PORTAL_RELATED_MAX } from "./limits";

export {
  fetchPortalClientUsers,
  fetchPortalClienteName,
  fetchPortalContactoNombre,
  fetchPortalOrgName,
} from "./identity";
export {
  fetchPortalFacturas,
  fetchPortalFactura,
  fetchPortalPagosFactura,
  fetchPortalNotasCreditoFactura,
} from "./queriesFacturas";



export async function fetchPortalEmbarques(clienteIds: string[], pagina?: number) {
  if (!clienteIds.length) return [];
  let consulta = embarquesPortal(clienteIds).order("portal_orden_eta").order("id");
  if (pagina === undefined) consulta = consulta.limit(PORTAL_LIST_MAX);
  else consulta = consulta.range(pagina * TAMANO_PAGINA_EMBARQUES, (pagina + 1) * TAMANO_PAGINA_EMBARQUES - 1);
  return (await unwrap(consulta)) ?? [];
}

export const TAMANO_PAGINA_EMBARQUES = 50;
const ESTADOS_INACTIVOS = '(Entregado,Cerrado,Cancelado,EIR,"Por liquidar")';

function embarquesPortal(clienteIds: string[]) {
  return supabase.from("embarques").select(PORTAL_EMBARQUE_LIST_COLUMNS)
    .in("cliente_id", clienteIds).is("deleted_at", null);
}

export async function fetchPortalResumenEmbarques(clienteIds: string[], hoy: string, hasta: string) {
  const [distribucion, recientes, arribos] = await Promise.all([
    supabase.rpc("portal_embarques_distribucion", { p_clientes: clienteIds }),
    unwrapOr(embarquesPortal(clienteIds).not("estado", "in", ESTADOS_INACTIVOS)
      .order("created_at", { ascending: false }).order("id").limit(5), []),
    unwrapOr(embarquesPortal(clienteIds).not("estado", "in", ESTADOS_INACTIVOS)
      .gt("eta", hoy).lte("eta", hasta).order("eta").order("id").limit(5), []),
  ]);
  if (distribucion.error) throw distribucion.error;
  return { distribucion: distribucion.data ?? [], recientes, arribos };
}

export async function fetchPortalEmbarque(id: string) {
  return unwrap(
    supabase
      .from("embarques")
      .select(PORTAL_EMBARQUE_DETAIL_COLUMNS)
      .eq("id", id)
      .is("deleted_at", null)
      .single(),
  );
}

// Un fallo en cualquier página debe llegar a la UI, sin presentar un expediente parcial.
export async function fetchPortalEventos(embarqueId: string) {
  return leerTodasLasPaginas("portal.eventos", (desde, hasta) =>
    supabase.from("eventos_embarque").select(PORTAL_EVENTO_COLUMNS)
      .eq("embarque_id", embarqueId).is("deleted_at", null)
      .order("fecha", { ascending: false }).order("id").range(desde, hasta),
    { lote: PORTAL_RELATED_MAX });
}

export async function fetchPortalDocumentos(embarqueId: string) {
  return leerTodasLasPaginas("portal.documentos", (desde, hasta) =>
    supabase.from("documentos_embarque").select(PORTAL_DOCUMENTO_COLUMNS)
      .eq("embarque_id", embarqueId).is("deleted_at", null)
      .order("created_at", { ascending: true }).order("id").range(desde, hasta),
    { lote: PORTAL_RELATED_MAX });
}

// Estados visibles para clientes en el portal. Borrador, Vencida y Cancelada se
// ocultan: trabajo interno o ruido sin valor. Alinear con RLS "Cliente read own cotizaciones".
// v13.339.0 (Q-01): incluye "Solicitada" para que el cliente vea su propia solicitud.
export const PORTAL_COTIZACION_ESTADOS_VISIBLES = [
  "Solicitada",
  "Enviada",
  "Aceptada",
  "Rechazada",
  "En operación",
] as const;

/** Propuestas que todavía admiten aceptación. El listado reciente tiene su propio límite. */
export async function contarCotizacionesPendientes(clienteIds: string[], hoy: string) {
  return countInChunks(clienteIds, async (ids) => {
    const { count, error } = await supabase.from("cotizaciones")
      .select("id", { count: "exact", head: true })
      .in("cliente_id", ids).eq("estado", "Enviada").is("deleted_at", null)
      .or("fecha_vigencia.is.null,fecha_vigencia.gte." + hoy);
    if (error) throw error;
    if (count == null) throw new Error("No se pudieron contar las cotizaciones pendientes.");
    return count;
  });
}

export async function fetchPortalCotizaciones(clienteIds: string[]) {
  if (!clienteIds.length) return [];
  const cotizaciones = await leerTodasLasPaginas("portal.cotizaciones", (desde, hasta) =>
    supabase
      .from("cotizaciones")
      .select(PORTAL_COTIZACION_LIST_COLUMNS)
      .in("cliente_id", clienteIds)
      .in("estado", PORTAL_COTIZACION_ESTADOS_VISIBLES)
      // v13.756.0: el portal nunca debe mostrar cotizaciones eliminadas.
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .order("id")
      .range(desde, hasta),
    { lote: PORTAL_LIST_MAX },
  );

  // Resolver expediente del embarque vinculado (cuando exista) en una segunda query batch.
  const embarqueIds = cotizaciones
    .map((c) => c.embarque_id)
    .filter((id): id is string => Boolean(id));
  if (embarqueIds.length === 0) {
    return cotizaciones.map((c) => ({ ...c, embarque_expediente: null as string | null }));
  }
  const embs = (await unwrap(
    supabase.from("embarques").select("id, expediente").in("id", embarqueIds).is("deleted_at", null),
  )) ?? [];
  const expById = new Map(embs.map((e) => [e.id, e.expediente]));
  return cotizaciones.map((c) => ({
    ...c,
    embarque_expediente: c.embarque_id ? expById.get(c.embarque_id) ?? null : null,
  }));
}

export async function fetchPortalCotizacion(id: string) {
  // Sin join embebido: RLS distinta en embarques puede colapsar .single() a PGRST116.
  // v13.301.90 (Fase Q.1): whitelist explícita en lugar de `select("*")` para
  // no exponer 30+ campos internos (tarifa, revalidación, prospecto, IDs de staff).
  const data = await unwrap(
    supabase
      .from("cotizaciones")
      .select(PORTAL_COTIZACION_DETAIL_COLUMNS)
      .eq("id", id)
      // v13.756.0: una cotización eliminada se trata como inexistente.
      .is("deleted_at", null)
      .maybeSingle(),
  );
  if (!data) return null;

  // Expediente del embarque vinculado (opcional, tolera fallo de RLS).
  let embarque_expediente: string | null = null;
  if (data.embarque_id) {
    const { data: emb } = await supabase
      .from("embarques")
      .select("expediente")
      .eq("id", data.embarque_id)
      .is("deleted_at", null)
      .maybeSingle();
    embarque_expediente = emb?.expediente ?? null;
  }
  return { ...data, embarque_expediente };
}
