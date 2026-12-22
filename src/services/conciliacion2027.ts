import { conciliacion2027 } from "@/lib/conciliacion2027";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import type { Database, Json } from "@/integrations/supabase/types";

type Contract = Database & {
  public: {
    Functions: {
      banco_operar: { Args: { p_cuenta: string; p_accion: string; p_datos: Json }; Returns: Json };
      invoice_documentar: { Args: { p_factura: string; p_datos: Json }; Returns: Json };
    };
  };
};
// Las respuestas de ambas funciones se validan en su servicio de dominio.
const cliente = z.custom<SupabaseClient<Contract>>(valor =>
  valor === supabase && typeof supabase.rpc === "function");
export function clienteConciliacion() {
  if (!conciliacion2027) throw new Error("Conciliación de laboratorio deshabilitada");
  return cliente.parse(supabase);
}
