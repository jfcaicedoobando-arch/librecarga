import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import type { Database, Json } from "@/integrations/supabase/types";

type Contract = Database & {
  public: {
    Functions: {
      conciliacion_habilitada: { Args: { p_org: string }; Returns: boolean };
      banco_corregir_pago_proveedor: {
        Args: { p_pago: string; p_cuenta: string; p_fecha: string; p_version: string | null; p_motivo: string | null };
        Returns: Json;
      };
      banco_corregir_cobro: { Args: { p_pago: string; p_cuenta: string; p_version: string | null; p_motivo: string | null }; Returns: Json };
      banco_operar: { Args: { p_cuenta: string; p_accion: string; p_datos: Json }; Returns: Json };
      banco_estado_pdf: { Args: { p_cuenta: string; p_accion: string; p_datos: Json }; Returns: Json };
      invoice_documentar: { Args: { p_factura: string; p_datos: Json }; Returns: Json };
      invoice_control: { Args: { p_factura: string }; Returns: Json };
    };
  };
};
// Las respuestas de ambas funciones se validan en su servicio de dominio.
const cliente = z.custom<SupabaseClient<Contract>>(valor =>
  valor === supabase && typeof supabase.rpc === "function");
export function clienteConciliacion() {
  return cliente.parse(supabase);
}

export async function consultarPiloto(organizationId: string) {
  const { data, error } = await clienteConciliacion().rpc("conciliacion_habilitada", { p_org: organizationId });
  if (error || typeof data !== "boolean") throw new Error("No se pudo verificar la modalidad de conciliación.");
  return data;
}
