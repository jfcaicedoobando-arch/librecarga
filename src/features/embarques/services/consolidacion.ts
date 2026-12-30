import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import type { Database, Json } from "@/integrations/supabase/types";

type Contrato = Omit<Database, "public"> & {
  public: Omit<Database["public"], "Functions"> & {
    Functions: Database["public"]["Functions"] & {
      embarque_consolidacion: { Args: { p_org: string; p_embarque: string }; Returns: Json };
    };
  };
};
const cliente = z.custom<SupabaseClient<Contrato>>(v => v === supabase && typeof supabase.rpc === "function");
const expediente = z.object({ id: z.uuid(), folio: z.string().min(1) });
const relacion = z.object({ origen: expediente, destino: expediente });

export async function consultarConsolidacion(organizacion: string, embarque: string) {
  const { data, error } = await cliente.parse(supabase).rpc("embarque_consolidacion", {
    p_org: organizacion, p_embarque: embarque,
  });
  if (error) throw error;
  if (data === null) return null;
  const { origen, destino } = relacion.parse(data);
  if (origen.id === destino.id || (origen.id !== embarque && destino.id !== embarque))
    throw new Error("La consolidación no corresponde al expediente.");
  const cancelado = origen.id === embarque;
  return { cancelado, relacionado: cancelado ? destino : origen };
}
