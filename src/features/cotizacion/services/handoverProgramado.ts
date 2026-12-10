import { supabase } from "@/integrations/supabase/client";
import { CAP_REPORTE_AMPLIO } from "@/constants/queryCaps";

export const LLAVE_HANDOVER_PENDIENTE = ["cotizaciones", "handover-programado"] as const;

export interface HandoverPendiente { cotizacionId: string; folio: string | null; fechaEstimada: string }

/** Oportunidades con una cotización aceptada esperando el handover manual. */
export async function fetchHandoversPendientes(): Promise<Map<string, HandoverPendiente>> {
  const { data, error } = await supabase.from("cotizaciones")
    .select("id, folio, oportunidad_id, fecha_estimada_operacion")
    .is("deleted_at", null).is("handover_liberado_at", null).eq("estado", "Aceptada")
    .not("fecha_estimada_operacion", "is", null).not("oportunidad_id", "is", null)
    .order("fecha_estimada_operacion").limit(CAP_REPORTE_AMPLIO);
  if (error) throw error;
  const mapa = new Map<string, HandoverPendiente>();
  for (const f of data ?? []) {
    if (!f.oportunidad_id || !f.fecha_estimada_operacion || mapa.has(f.oportunidad_id)) continue;
    mapa.set(f.oportunidad_id, { cotizacionId: f.id, folio: f.folio, fechaEstimada: f.fecha_estimada_operacion });
  }
  return mapa;
}

export async function fetchInicioTarifa(tarifaId: string | null): Promise<string | null> {
  if (!tarifaId) return null;
  const { data, error } = await supabase.from("costeo_tarifas").select("vigente_desde").eq("id", tarifaId).maybeSingle();
  if (error) throw error;
  return data?.vigente_desde ?? null;
}

export async function programarHandover(cotizacionId: string, fecha: string): Promise<void> {
  const { error } = await supabase.rpc("cotizacion_programar_handover", { p_cotizacion_id: cotizacionId, p_fecha: fecha });
  if (error) throw error;
}

export async function pasarAHandover(cotizacionId: string): Promise<void> {
  const { error } = await supabase.rpc("cotizacion_pasar_a_handover", { p_cotizacion_id: cotizacionId });
  if (error) throw error;
}
