import { supabase } from "@/integrations/supabase/client";

type RpcTcEmbarque = (
  name: "cotizacion_tc_embarque",
  args: { p_id: string; p_tc: number | null },
) => PromiseLike<{ data: unknown; error: { message: string } | null }>;

export async function tcEmbarque(id: string, tc: number | null = null): Promise<boolean> {
  // SAFE-CAST: RPC incremental 0179 pendiente de generación de tipos.
  const { data, error } = await (supabase.rpc as typeof supabase.rpc & RpcTcEmbarque)("cotizacion_tc_embarque", { p_id: id, p_tc: tc });
  if (error) throw new Error(error.message);
  if (typeof data !== "boolean") throw new Error("No se pudo verificar el tipo de cambio.");
  return data;
}
