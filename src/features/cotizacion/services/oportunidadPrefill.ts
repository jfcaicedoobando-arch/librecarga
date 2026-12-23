import { supabase } from "@/integrations/supabase/client";

export interface OportunidadClientePrefill {
  id: string;
  cliente_id: string | null;
  modo: string | null;
  origen: string | null;
  destino: string | null;
  puerto_origen_id: string | null;
  puerto_destino_id: string | null;
  moneda: string | null;
}

const CAMPOS = "id, cliente_id, modo, origen, destino, puerto_origen_id, puerto_destino_id, moneda";

export async function fetchOportunidadParaCotizacion(
  oportunidadId: string, orgPricing?: string,
): Promise<OportunidadClientePrefill | null> {
  // En transporte y almacenaje el cliente se lee en paralelo a la tarifa.
  const consulta = orgPricing
    ? supabase.from("crm_oportunidades")
      .select(`${CAMPOS}, etapa:crm_etapas_pipeline!etapa_id!inner(tipo)`).is("deleted_at", null)
      .eq("organization_id", orgPricing).eq("etapa.organization_id", orgPricing)
      .eq("etapa.tipo", "abierta").eq("etapa.activa", true).is("etapa.deleted_at", null)
    : supabase.from("crm_oportunidades").select(CAMPOS).is("deleted_at", null);
  const { data, error } = await consulta.eq("id", oportunidadId).maybeSingle();
  if (error || !data) return null;
  return data;
}
