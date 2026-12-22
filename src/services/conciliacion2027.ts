import { conciliacion2027 } from "@/lib/conciliacion2027";
import { fromDb } from "@/lib/supabase/cast";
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
export function clienteConciliacion() {
  if (!conciliacion2027) throw new Error("Conciliación de laboratorio deshabilitada");
  return fromDb<SupabaseClient<Contract>>(supabase);
}
