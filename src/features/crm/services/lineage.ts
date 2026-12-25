import { supabase } from "@/integrations/supabase/client";
import { unwrap, unwrapOr } from "@/lib/supabase/response";

export interface LeadOportunidadRow {
  id: string;
  nombre: string;
  monto_estimado: number | null;
  moneda: string;
  probabilidad: number | null;
  fecha_estimada_cierre: string | null;
}

export interface LineageCotRow {
  id: string;
  folio: string;
  estado: string;
  modo: string;
  embarque_id: string | null;
  created_at: string;
}

export interface LineageEmbRow {
  id: string;
  expediente: string | null;
  estado: string;
  modo: string;
}

export interface LineageLead {
  id: string;
  empresa: string;
  estado: string;
}

export async function fetchLeadLineage(leadId: string): Promise<LeadOportunidadRow[]> {
  const data = await unwrapOr(
    supabase
      .from("crm_oportunidades")
      .select("id, nombre, monto_estimado, moneda, probabilidad, fecha_estimada_cierre")
      .eq("lead_id", leadId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false }),
    [],
  );
  return data;
}

export async function fetchOportunidadCotsLineage(
  oportunidadId: string,
): Promise<LineageCotRow[]> {
  const data = await unwrapOr(
    supabase
      .from("cotizaciones")
      .select("id, folio, estado, modo, embarque_id, created_at")
      .eq("oportunidad_id", oportunidadId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false }),
    [],
  );
  return data;
}

export async function fetchEmbarquesByIds(ids: string[]): Promise<LineageEmbRow[]> {
  if (ids.length === 0) return [];
  const data = await unwrapOr(
    supabase
      .from("embarques")
      .select("id, expediente, estado, modo")
      .in("id", ids)
      .is("deleted_at", null),
    [],
  );
  return data;
}

export async function fetchLeadResumen(leadId: string): Promise<LineageLead | null> {
  // v13.823.120 — sólo registros vivos: un lead archivado ya no debe mostrarse
  // como "Lead de origen" (getLead y los listados ya lo ocultan). El historial
  // y el resto de relaciones no se tocan; simplemente no hay origen visible.
  const data = await unwrap(
    supabase
      .from("crm_leads")
      .select("id, empresa, estado")
      .eq("id", leadId)
      .is("deleted_at", null)
      .maybeSingle(),
  );
  return data ?? null;
}
