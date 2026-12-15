import { supabase } from "@/integrations/supabase/client";

export async function tcEmbarque(id: string, tc: number | null = null): Promise<boolean> {
  // SAFE-CAST: RPC incremental 0179 pendiente de generación de tipos.
  const { data, error } = await (supabase.rpc as unknown as (
    name: "cotizacion_tc_embarque", args: { p_id: string; p_tc: number | null }
  ) => Promise<{ data: unknown; error: { message: string } | null }>)("cotizacion_tc_embarque", { p_id: id, p_tc: tc });
  if (error) throw new Error(error.message);
  if (typeof data !== "boolean") throw new Error("No se pudo verificar el tipo de cambio.");
  return data;
}
