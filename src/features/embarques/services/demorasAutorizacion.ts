import { supabase } from "@/integrations/supabase/client";
import type { TipoConceptoDemora } from "../domain/demorasAutorizacion";

const CAMPOS = "id, autorizacion_estado, deleted_at, moneda";

/** Lee sólo las demoras pendientes del embarque (costo y venta). */
export async function fetchDemorasPendientes(embarqueId: string) {
  const [costo, venta] = await Promise.all([
    supabase.from("conceptos_costo").select(`${CAMPOS}, concepto, monto`)
      .eq("embarque_id", embarqueId).eq("autorizacion_estado", "pendiente").is("deleted_at", null).limit(200),
    supabase.from("conceptos_venta").select(`${CAMPOS}, descripcion, total`)
      .eq("embarque_id", embarqueId).eq("autorizacion_estado", "pendiente").is("deleted_at", null).limit(200),
  ]);
  if (costo.error) throw costo.error;
  if (venta.error) throw venta.error;
  return { costos: costo.data ?? [], ventas: venta.data ?? [] };
}

export async function decidirDemora(input: {
  id: string; tipo: TipoConceptoDemora; decision: "autorizar" | "rechazar"; motivo?: string;
}): Promise<void> {
  const { error } = await supabase.rpc("autorizar_demora", {
    p_concepto_id: input.id, p_tipo: input.tipo, p_decision: input.decision,
    p_motivo: input.motivo ?? undefined,
  });
  if (error) throw error;
}
