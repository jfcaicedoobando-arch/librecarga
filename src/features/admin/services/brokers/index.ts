/** Servicio de brokers: listado (RLS) y alta por invitación (edge). */
import { supabase } from "@/integrations/supabase/client";
import { invokeUserManagement } from "@/services/userManagement/invoke";
import { leerTodasLasPaginas } from "@/lib/supabase/paginado";
import { errorDeEdgeFunction } from "../usuario/mutaciones.errores";

export interface BrokerFila {
  id: string;
  nombre: string;
  email: string;
  comision_pct: number;
  comision_kam_pct: number | null;
  activo: boolean;
  user_id: string | null;
  created_at: string;
}

export interface AltaBrokerInput {
  nombre: string;
  email: string;
  comision_pct: number;
  organization_id: string;
}

export async function listarBrokers(organizationId: string): Promise<BrokerFila[]> {
  return leerTodasLasPaginas("admin.brokers", (desde, hasta) => supabase
    .from("crm_brokers")
    .select("id, nombre, email, comision_pct, comision_kam_pct, activo, user_id, created_at")
    .eq("organization_id", organizationId)
    .order("nombre").order("id").range(desde, hasta), { lote: 500 });
}

export async function crearBroker(input: AltaBrokerInput): Promise<void> {
  const { data, error } = await invokeUserManagement({ action: "invite-broker", ...input });
  if (error) throw await errorDeEdgeFunction(error, "No se pudo invitar al broker. Intenta de nuevo.");
  const payloadError = (data as { error?: string } | null)?.error;
  if (payloadError) throw new Error(payloadError);
}

export interface ResumenComisionBroker {
  broker_id: string; broker: string; devengado_mxn: number; liquidado_pendiente_mxn: number; pagado_mxn: number;
}
export interface LiquidacionBroker {
  id: string; broker_id: string; broker: string; periodo: string; total_mxn: number; estado: string;
  revision: boolean; recuperar_mxn: number; aprobada: boolean;
}

export async function setPorcentajesBroker(id: string, brokerPct: number, kamPct: number | null): Promise<void> {
  const { error } = await supabase.rpc("crm_broker_set_porcentajes", {
    // SAFE-CAST: 0064 admite NULL explícito en p_kam_pct para conservar el % normal del KAM.
    p_broker_id: id, p_broker_pct: brokerPct, p_kam_pct: kamPct as number,
  });
  if (error) throw error;
}

export async function recalcularComisionesBroker(): Promise<number> {
  const { data, error } = await supabase.rpc("crm_brokers_recalcular_comisiones");
  if (error) throw error;
  return data ?? 0;
}

export async function resumenComisionesBroker(): Promise<ResumenComisionBroker[]> {
  return leerTodasLasPaginas("admin.comisionesBroker", (desde, hasta) => supabase
    .rpc("crm_brokers_comisiones_resumen").order("broker").order("broker_id").range(desde, hasta), { lote: 500 });
}

export async function liquidacionesPendientesBroker(organizationId: string): Promise<LiquidacionBroker[]> {
  return leerTodasLasPaginas("admin.liquidacionesBroker", (desde, hasta) => supabase
    .rpc("crm_brokers_liquidaciones_revision", { p_org: organizationId })
    .order("periodo").order("id").range(desde, hasta), { lote: 200 });
}

export async function liquidarBroker(brokerId: string, periodo: string): Promise<void> {
  const { error } = await supabase.rpc("crm_generar_liquidacion_broker", { p_broker_id: brokerId, p_periodo: periodo });
  if (error) throw error;
}

/** Aprobación previa al pago: sólo Administración o Gerencia comercial (lo valida la RPC). */
export async function aprobarLiquidacionBroker(id: string): Promise<void> {
  const { error } = await supabase.rpc("crm_aprobar_liquidacion_broker", { p_id: id });
  if (error) throw error;
}

export async function pagarLiquidacionBroker(id: string, fecha: string, referencia: string): Promise<void> {
  const { error } = await supabase.rpc("crm_pagar_liquidacion_broker", { p_id: id, p_fecha: fecha, p_referencia: referencia });
  if (error) throw error;
}
