import { captureAuthDataScope } from "@/lib/auth/authOperationScope";
/**
 * Lecturas y escrituras de la Solicitud a Pricing (CRM Fase 5).
 * Estado y reloj sólo cambian por RPC (la base lo impone con trigger).
 */
import { supabase } from "@/integrations/supabase/client";
import type {
  OpcionPricingForm, OpcionPricingRow, SolicitudPricingInsert, SolicitudPricingRow,
} from "./tiposPricing";

import { ESTADOS_EN_TRABAJO } from "./estadosPricing";
import { OPORTUNIDAD_PRICING } from "./oportunidadCotizable";

export const PAGINA_PRICING = 25;
const COLS_SOL = `*, ${OPORTUNIDAD_PRICING}` as const;

export async function listarSolicitudesOportunidad(oportunidadId: string): Promise<SolicitudPricingRow[]> {
  const { data, error } = await supabase
    .from("crm_solicitudes_pricing").select(COLS_SOL)
    .eq("oportunidad_id", oportunidadId).is("deleted_at", null)
    .order("created_at", { ascending: false }).limit(50);
  if (error) throw error;
  return data ?? [];
}

export async function listarBandejaPricing(
  estado: string, pagina: number, modo = "todos", solicitanteId?: string | null,
): Promise<{ filas: SolicitudPricingRow[]; total: number }> {
  if (estado === "borrador" && !solicitanteId) return { filas: [], total: 0 };
  const desde = pagina * PAGINA_PRICING;
  let q = supabase.from("crm_solicitudes_pricing").select(COLS_SOL, { count: "exact" }).is("deleted_at", null);
  if (estado === "todos") q = q.neq("estado", "borrador");
  else if (estado === "respondida" || estado === "cotizada") q = q.filter("estado_bandeja_pricing", "eq", estado);
  else if (estado === "abiertas") q = q.in("estado", [...ESTADOS_EN_TRABAJO]);
  else if (estado === "borrador") q = q.eq("estado", "borrador").eq("solicitante_id", solicitanteId!);
  else q = q.eq("estado", estado);
  if (modo !== "todos") q = q.eq("servicio", modo);
  const { data, error, count } = await q
    .order("vence_at", { ascending: true, nullsFirst: false })
    .order("id").range(desde, desde + PAGINA_PRICING - 1);
  // PostgREST puede rechazar un offset fuera del total; la portada informa el conteo vigente para corregir la URL.
  if (error?.code === "PGRST103" && pagina > 0) return listarBandejaPricing(estado, 0, modo, solicitanteId);
  if (error) throw error;
  return { filas: data ?? [], total: count ?? 0 };
}

export async function resolverClienteOportunidad(op: { id: string; nombre: string; cliente_nombre?: string | null }): Promise<string> {
  if (op.cliente_nombre?.trim()) return op.cliente_nombre.trim();
  try {
    const { data } = await supabase
      .from("crm_oportunidad_empresa")
      .select("empresa:crm_empresas(nombre, deleted_at)")
      .eq("oportunidad_id", op.id)
      .limit(1)
      .maybeSingle();
    const empresa = (data as { empresa?: { nombre?: string | null; deleted_at?: string | null } | null } | null)?.empresa;
    if (empresa && !empresa.deleted_at && empresa.nombre?.trim()) return empresa.nombre.trim();
  } catch {
    // Falla suave: usa el nombre de la oportunidad como respaldo.
  }
  return op.nombre;
}

export async function obtenerSolicitud(id: string): Promise<SolicitudPricingRow | null> {
  const { data, error } = await supabase
    .from("crm_solicitudes_pricing").select(COLS_SOL).eq("id", id).is("deleted_at", null).maybeSingle();
  if (error) throw error;
  return data;
}

export async function crearSolicitud(input: SolicitudPricingInsert): Promise<SolicitudPricingRow> {
  // folio, estado y autoría los asigna la base.
  const { data, error } = await supabase
    .from("crm_solicitudes_pricing").insert({ ...input, folio: "" }).select(COLS_SOL).single();
  if (error?.code === "23505" && input.id) {
    // El servidor pudo confirmar la primera alta antes de perderse su respuesta.
    const { userId } = captureAuthDataScope();
    if (!userId) throw error;
    let q = supabase.from("crm_solicitudes_pricing").update(camposEditables(input))
      .eq("id", input.id).eq("created_by", userId).eq("organization_id", input.organization_id)
      .eq("estado", "borrador").is("deleted_at", null);
    q = input.oportunidad_id ? q.eq("oportunidad_id", input.oportunidad_id) : q.is("oportunidad_id", null);
    const recuperada = await q.select(COLS_SOL).maybeSingle();
    if (recuperada.error) throw recuperada.error;
    if (recuperada.data) return recuperada.data;
  }
  if (error) throw error;
  return data;
}

function camposEditables(cambios: Partial<SolicitudPricingInsert>) {
  const { id: _id, folio: _f, estado: _e, organization_id: _o, oportunidad_id: _p, created_by: _a, ...resto } = cambios;
  return resto;
}

export async function actualizarSolicitud(id: string, cambios: Partial<SolicitudPricingInsert>): Promise<void> {
  const { data, error } = await supabase
    .from("crm_solicitudes_pricing").update(camposEditables(cambios)).eq("id", id).select("id").maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("LC_PRICING_SIN_PERMISO");
}

async function rpcEstado(fn: "crm_enviar_solicitud_pricing" | "crm_responder_solicitud_pricing" | "crm_cancelar_solicitud_pricing", id: string) {
  const { error } = await supabase.rpc(fn, { p_id: id });
  if (error) throw error;
}
export const enviarSolicitud = (id: string) => rpcEstado("crm_enviar_solicitud_pricing", id);
export const responderSolicitud = (id: string) => rpcEstado("crm_responder_solicitud_pricing", id);
export const cancelarSolicitud = (id: string) => rpcEstado("crm_cancelar_solicitud_pricing", id);

export async function listarOpciones(solicitudId: string): Promise<OpcionPricingRow[]> {
  const { data, error } = await supabase
    .from("crm_pricing_opciones").select("*").eq("solicitud_id", solicitudId)
    .order("orden", { ascending: true }).limit(50);
  if (error) throw error;
  return data ?? [];
}

export async function guardarOpcion(input: {
  id?: string; solicitudId: string; organizationId: string; orden: number; datos: OpcionPricingForm;
}): Promise<void> {
  const fila = { ...input.datos, solicitud_id: input.solicitudId, organization_id: input.organizationId, orden: input.orden };
  const { error } = input.id
    ? await supabase.from("crm_pricing_opciones").update(fila).eq("id", input.id)
    : await supabase.from("crm_pricing_opciones").insert(fila);
  if (error) throw error;
}

export async function eliminarOpcion(id: string): Promise<void> {
  const { error } = await supabase.from("crm_pricing_opciones").delete().eq("id", id);
  if (error) throw error;
}

export interface UsuarioOrg { user_id: string; nombre: string; role: string }
export async function listarUsuariosOrg(): Promise<UsuarioOrg[]> {
  const { data, error } = await supabase.rpc("crm_usuarios_org");
  if (error) throw error;
  return data ?? [];
}
