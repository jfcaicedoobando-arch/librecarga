/**
 * Helpers de carga de datos para facturapi-emitir-nota-credito.
 * Aíslan ramas/`??` para reducir la complejidad ciclomática del handler.
 */
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.120.1";
import type { NotaCreditoContext, ReferenciasEmbarque } from "./helpers.ts";
import { conceptosNotaCredito } from "./conceptos.ts";
import { authorizeOrgRole, ROLES_EMISOR_FISCAL } from "../_shared/auth.ts";
import type { FacturapiAmbiente } from "../_shared/facturapiAuth.ts";
import {
  ambienteCfdiOrigen, MENSAJE_AMBIENTE_CFDI_ORIGEN,
  MENSAJE_PERFIL_CFDI_ORIGEN, perfilCfdiOrigen, type PerfilCfdiOrigen,
} from "../_shared/perfilCfdiOrigen.ts";

export type SupabaseLike = SupabaseClient;


interface NcRow {
  id: string;
  factura_id: string;
  organization_id: string;
  serie: string | null;
  uso_cfdi: string | null;
  forma_pago: string | null;
  moneda: string | null;
  tipo_cambio: number | string | null;
  conceptos: unknown;
  facturapi_id: string | null;
  estado: string;
  monto?: number | string | null;
  updated_at?: string | null;
}

interface FacturaRow {
  id: string;
  organization_id?: string;
  ambiente?: string | null;
  evaluacion_fiscal?: unknown;
  snapshot_emision?: unknown;
  uuid_fiscal: string | null;
  cliente_id: string;
  rfc_cliente: string | null;
  uso_cfdi: string | null;
  forma_pago: string | null;
  embarque_id: string | null;
  expediente: string | null;
  referencia_bl: string | null;
}

interface ClienteRow {
  id: string;
  nombre: string;
  rfc: string | null;
  codigo_postal: string | null;
  regimen_fiscal: string | null;
  uso_cfdi_default?: string | null;
}

/**
 * Ola 3 · B — Estados de NC realmente timbrables: la tabla del detalle sólo
 * ofrece "Timbrar" en `Borrador`, y la máquina canónica
 * (`guard_nc_cliente_transicion`) permite además `Aprobada → Timbrada`
 * (legado). Timbrada/Aplicada/Cancelada nunca llegan a FacturAPI.
 */
export const ESTADOS_NC_TIMBRABLES: readonly string[] = ["Borrador", "Aprobada"];

export async function loadNc(supabase: SupabaseLike, id: string): Promise<NcRow | null> {
  const { data } = await supabase
    .from("factura_notas_credito")
    .select("id, factura_id, organization_id, serie, uso_cfdi, forma_pago, moneda, tipo_cambio, conceptos, facturapi_id, estado, monto, updated_at")
    .eq("id", id)
    // Ola 3 · B: una NC en papelera no es timbrable ni por llamada directa.
    .is("deleted_at", null)
    .maybeSingle();
  return (data as NcRow | null) ?? null;
}


export async function loadFactura(supabase: SupabaseLike, id: string, organizationId: string): Promise<FacturaRow | null> {
  const { data } = await supabase
    .from("facturas")
    .select("id, organization_id, uuid_fiscal, cliente_id, rfc_cliente, uso_cfdi, forma_pago, embarque_id, expediente, referencia_bl, ambiente, evaluacion_fiscal, snapshot_emision")
    .eq("id", id)
    .eq("organization_id", organizationId)
    // Ola 3 · B: no se timbra una NC contra una factura en papelera.
    .is("deleted_at", null)
    .maybeSingle();
  return (data as FacturaRow | null) ?? null;
}

export async function loadCliente(supabase: SupabaseLike, id: string): Promise<ClienteRow | null> {
  const { data } = await supabase
    .from("clientes")
    .select("id, nombre, rfc, codigo_postal, regimen_fiscal, uso_cfdi_default")
    .eq("id", id)
    .is("deleted_at", null)
    .maybeSingle();
  return (data as ClienteRow | null) ?? null;
}

export async function loadEmailPrincipal(supabase: SupabaseLike, clienteId: string): Promise<string | null> {
  // La columna `es_principal` fue removida; tomamos el contacto más antiguo con email.
  const { data } = await supabase
    .from("contactos_cliente")
    .select("email")
    .eq("cliente_id", clienteId)
    .is("deleted_at", null)
    .not("email", "is", null)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  return ((data as { email: string | null } | null)?.email) ?? null;
}


export async function loadReferenciasEmbarque(
  supabase: SupabaseLike,
  factura: FacturaRow,
): Promise<ReferenciasEmbarque> {
  let refExpediente: string | null = factura.expediente ?? null;
  let refBlMaster: string | null = null;
  let refBlHouse: string | null = factura.referencia_bl ?? null;
  if (factura.embarque_id) {
    const { data: emb } = await supabase
      .from("embarques")
      .select("expediente, bl_master, bl_house")
      .eq("id", factura.embarque_id)
      .maybeSingle();
    const row = emb as { expediente?: string | null; bl_master?: string | null; bl_house?: string | null } | null;
    if (row) {
      refExpediente = row.expediente ?? refExpediente;
      refBlMaster = row.bl_master ?? null;
      refBlHouse = row.bl_house ?? refBlHouse;
    }
  }
  return { expediente: refExpediente, bl_master: refBlMaster, bl_house: refBlHouse };
}


function receptorNc(factura: FacturaRow, cliente: ClienteRow, email: string | null) {
  const rfc = factura.evaluacion_fiscal != null ? cliente.rfc : factura.rfc_cliente ?? cliente.rfc;
  return { legal_name: cliente.nombre, tax_id: rfc ?? "", tax_system: cliente.regimen_fiscal ?? "",
    address: { zip: cliente.codigo_postal ?? "" }, email };
}

export function buildNcContextFromRows(
  nc: NcRow,
  factura: FacturaRow,
  cliente: ClienteRow,
  email: string | null,
  referencias: ReferenciasEmbarque | null = null,
): NotaCreditoContext {
  const fiscal = factura.evaluacion_fiscal != null;
  const usoCfdi = nc.uso_cfdi ?? (fiscal ? "G02" : factura.uso_cfdi ?? cliente.uso_cfdi_default ?? "G02");
  const formaPago = nc.forma_pago ?? factura.forma_pago ?? "";
  const moneda = nc.moneda ?? "MXN";
  const conceptos = conceptosNotaCredito(nc.conceptos);
  return {
    serie: nc.serie ?? null,
    uso_cfdi: usoCfdi,
    forma_pago: formaPago,
    moneda,
    tipo_cambio: Number(nc.tipo_cambio ?? 1),
    uuid_factura_relacionada: factura.uuid_fiscal ?? "",
    receptor: receptorNc(factura, cliente, email),
    conceptos,
    referencias,
  };
}

/**
 * Ola 4 · N1 — claim atómico de timbrado, mismo patrón que `claimFactura`
 * de facturapi-emitir/emitir.ts: reclama la fila poniendo
 * `facturapi_id = PENDING:<uuid>` SÓLO si sigue NULL. Dos requests
 * concurrentes ya no pasan ambos el check-then-act: el segundo UPDATE no
 * matchea ninguna fila y devuelve 409.
 */
export type NcClaimResult =
  | { ok: true; claimTag: string; claimAt: string; release: () => Promise<void> }
  | { ok: false; status: number; body: unknown };

export async function claimNotaCredito(supabase: SupabaseLike, notaCreditoId: string, updatedAt?: string): Promise<NcClaimResult> {
  const claimTag = `PENDING:${crypto.randomUUID()}`;
  const claimAt = new Date().toISOString();
  let query = supabase
    .from("factura_notas_credito")
    .update({ facturapi_id: claimTag, facturapi_claim_at: claimAt })
    .eq("id", notaCreditoId)
    .is("facturapi_id", null)
    // Ola 3 · B: el claim repite el guard de vivo + estado timbrable para
    // cerrar la carrera entre preload y claim.
    .is("deleted_at", null)
    .in("estado", ESTADOS_NC_TIMBRABLES);
  if (updatedAt) query = query.eq("updated_at", updatedAt);
  const { data: claimed, error: claimErr } = await query.select("id").maybeSingle();
  if (claimErr) {
    console.error("[facturapi-emitir-nota-credito] claim_failed", claimErr.message);
    const safeMsg = /^LC_[A-Z0-9_]+/.test(claimErr.message ?? "")
      ? claimErr.message
      : "No se pudo reservar la nota de crédito para timbrado.";
    return { ok: false, status: claimErr.code === "23514" ? 409 : 500,
      body: { error: "claim_failed", message: safeMsg } };
  }
  if (!claimed) {
    return { ok: false, status: 409, body: { error: "ya_timbrada", message: "Otro proceso ya está timbrando esta nota de crédito." } };
  }
  const release = async () => {
    await supabase
      .from("factura_notas_credito")
      .update({ facturapi_id: null, facturapi_claim_at: null })
      .eq("id", notaCreditoId)
      .eq("facturapi_id", claimTag);
  };
  return { ok: true, claimTag, claimAt, release };
}

export type PreloadResult =
  | { ok: true; nc: NcRow; factura: FacturaRow; cliente: ClienteRow; email: string | null; referencias: ReferenciasEmbarque;
    origen: PerfilCfdiOrigen | null; ambiente: FacturapiAmbiente }
  | { ok: false; status: number; body: unknown };

export async function preloadNcContext(
  supabase: SupabaseLike,
  notaCreditoId: string,
  usuarioId?: string,
): Promise<PreloadResult> {
  const nc = await loadNc(supabase, notaCreditoId);
  if (!nc) return { ok: false, status: 404, body: { error: "nota_credito_not_found" } };
  if (usuarioId && !(await authorizeOrgRole(supabase, usuarioId, nc.organization_id, ROLES_EMISOR_FISCAL))) {
    return { ok: false, status: 403, body: { error: "forbidden" } };
  }
  if (nc.facturapi_id) return { ok: false, status: 409, body: { error: "ya_timbrada", message: "Esta nota de crédito ya fue timbrada." } };
  // Ola 3 · B: boundary de estado server-side (Timbrada/Aplicada/Cancelada nunca al PAC).
  if (!ESTADOS_NC_TIMBRABLES.includes(nc.estado)) {
    return { ok: false, status: 409, body: { error: "estado_no_timbrable", message: `Esta nota de crédito está en estado "${nc.estado}" y ya no se puede timbrar.` } };
  }
  const factura = await loadFactura(supabase, nc.factura_id, nc.organization_id);
  if (!factura) return { ok: false, status: 404, body: { error: "factura_not_found" } };
  if (!factura.uuid_fiscal) return { ok: false, status: 409, body: { error: "factura_sin_uuid", message: "La factura original no tiene UUID fiscal. Timbra la factura primero." } };
  const ambiente = ambienteCfdiOrigen(factura, nc.organization_id);
  if (!ambiente) return { ok: false, status: 409, body: { error: "ambiente_cfdi_origen", message: MENSAJE_AMBIENTE_CFDI_ORIGEN } };
  const origen = perfilCfdiOrigen(factura, nc.organization_id);
  if (origen === "incompleto") return { ok: false, status: 409, body: { error: "perfil_cfdi_origen", message: MENSAJE_PERFIL_CFDI_ORIGEN } };
  const cliente = origen?.receptor ?? await loadCliente(supabase, factura.cliente_id);
  if (!cliente) return { ok: false, status: 404, body: { error: "cliente_not_found" } };
  const email = await loadEmailPrincipal(supabase, factura.cliente_id);
  const referencias = await loadReferenciasEmbarque(supabase, factura);
  return { ok: true, nc, factura, cliente, email, referencias, origen, ambiente };
}
