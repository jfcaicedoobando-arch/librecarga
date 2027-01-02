import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import type { Database, Json } from "@/integrations/supabase/types";

// La vista previa envía dos nulos explícitos. La intersección con las firmas
// generadas volvería a exigir cadenas antes de tener una propuesta.
type CorreccionBancaria = "banco_revisar_lote" | "banco_corregir_cobro" | "banco_corregir_pago_proveedor"
  | "ag06_reasignar" | "ag06_pago_historico" | "ag06_propuesta";
type Contract = Omit<Database, "public"> & {
  public: Omit<Database["public"], "Functions"> & {
    Functions: Omit<Database["public"]["Functions"], CorreccionBancaria> & {
      conciliacion_habilitada: { Args: { p_org: string }; Returns: boolean };
      banco_corregir_pago_proveedor: {
        Args: { p_pago: string; p_cuenta: string; p_fecha: string; p_version: string | null; p_motivo: string | null };
        Returns: Json;
      };
      banco_revisar_lote: { Args: { p_lote: string; p_version: string | null; p_motivo: string | null }; Returns: Json };
      banco_corregir_cobro: { Args: { p_pago: string; p_cuenta: string; p_version: string | null; p_motivo: string | null }; Returns: Json };
      ag06_reasignar: {
        Args: { p_factura: string; p_destino: string; p_costo: string | null; p_version: string | null; p_motivo: string | null; p_intento: string | null };
        Returns: Json;
      };
      ag06_pago_historico: {
        Args: { p_org: string; p_datos: Json; p_version: string | null; p_clave: string | null; p_revisado: boolean };
        Returns: Json;
      };
      ag06_propuesta: {
        Args: { p_id: string; p_accion: string; p_version: string | null; p_factura: string | null };
        Returns: Json;
      };
      ag09_fiscal: { Args: { p_factura: string; p_accion: string; p_datos: Json }; Returns: Json };
      ag19_erp: { Args: { p_accion: string; p_datos: Json }; Returns: Json };
      ag19_consultar_facturas: { Args: { p_cliente: string }; Returns: Json };
      banco_expediente_cobro: { Args: { p_linea: string; p_accion: string; p_datos: Json }; Returns: Json };
      banco_corregir_lote: { Args: { p_linea: string; p_movimiento: string; p_datos: Json }; Returns: Json };
      banco_operar: { Args: { p_cuenta: string; p_accion: string; p_datos: Json }; Returns: Json };
      banco_contar_pendientes_pago: { Args: never; Returns: number };
      banco_reps_agrupados: { Args: { p_movimientos: string[] }; Returns: { movimiento: string; folio: string | null }[] };
      banco_reintegros_conciliados: { Args: { p_movimientos: string[] }; Returns: { movimiento: string }[] };
      banco_vinculos_pdf_movimiento: {
        Args: { p_movimientos: string[] };
        Returns: { movimiento: string; estado: string; cuenta: string; mes: string | null; linea: string | null }[];
      };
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
