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

export async function fetchOportunidadParaCotizacion(
  oportunidadId: string,
): Promise<OportunidadClientePrefill | null> {
  const { data, error } = await supabase
    .from("crm_oportunidades")
    .select("id, cliente_id, modo, origen, destino, puerto_origen_id, puerto_destino_id, moneda")
    .eq("id", oportunidadId)
    .is("deleted_at", null)
    .maybeSingle();
  if (error || !data) return null;
  return data;
}
