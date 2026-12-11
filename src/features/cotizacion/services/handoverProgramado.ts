import { supabase } from "@/integrations/supabase/client";
import { leerTodasLasPaginas } from "@/lib/supabase/paginado";

export interface HandoverPendiente { cotizacionId: string; folio: string | null; fechaEstimada: string }

/** Oportunidades con una cotización aceptada esperando el handover manual. */
export async function fetchHandoversPendientes(): Promise<Map<string, HandoverPendiente>> {
  const data = await leerTodasLasPaginas("cotizaciones.handoverPendiente", (desde, hasta) => supabase.from("cotizaciones")
    .select("id, folio, oportunidad_id, fecha_estimada_operacion")
    .is("deleted_at", null).is("handover_liberado_at", null).eq("estado", "Aceptada")
    .not("fecha_estimada_operacion", "is", null).not("oportunidad_id", "is", null)
    .order("fecha_estimada_operacion").order("id").range(desde, hasta));
  const mapa = new Map<string, HandoverPendiente>();
  for (const f of data) {
    if (!f.oportunidad_id || !f.fecha_estimada_operacion || mapa.has(f.oportunidad_id)) continue;
    mapa.set(f.oportunidad_id, { cotizacionId: f.id, folio: f.folio, fechaEstimada: f.fecha_estimada_operacion });
  }
  return mapa;
}

export async function fetchInicioTarifa(tarifaId: string | null): Promise<string | null> {
  if (!tarifaId) return null;
  const { data, error } = await supabase.from("costeo_tarifas").select("vigente_desde").eq("id", tarifaId).maybeSingle();
  if (error) throw error;
  if (!data?.vigente_desde) throw new Error("No se pudo verificar el inicio de vigencia de la tarifa.");
  return data.vigente_desde;
}

export async function fetchEstadoHandover(cotizacionId: string) {
  const { data, error } = await supabase.rpc("cotizacion_estado_handover_programado", { p_cotizacion_id: cotizacionId }).single();
  if (error) throw error;
  if (!data?.inicio) throw new Error("No se pudo verificar el estado del handover.");
  return data;
}

export async function programarHandover(cotizacionId: string, fecha: string, esperada: string | null): Promise<void> {
  const { error } = await supabase.rpc("cotizacion_programar_handover_revisado", {
    p_cotizacion_id: cotizacionId, p_fecha: fecha, p_fecha_esperada: esperada ?? undefined,
  });
  if (error) throw error;
}

export async function pasarAHandover(cotizacionId: string): Promise<void> {
  const { error } = await supabase.rpc("cotizacion_pasar_a_handover", { p_cotizacion_id: cotizacionId });
  if (error) throw error;
}
