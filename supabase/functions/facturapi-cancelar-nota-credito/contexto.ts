/**
 * Precarga y validación de contexto para cancelar una nota de crédito.
 * Extraído de index.ts (Ola 4) para bajar la complejidad ciclomática del
 * handler principal por debajo del límite de ESLint.
 */
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.120.1";
import { authorizeOrgRole, ROLES_EMISOR_FISCAL } from "../_shared/auth.ts";
import type { FacturapiAmbiente } from "../_shared/facturapiAuth.ts";
import { MOTIVOS_CANCELACION_SAT } from "../_shared/facturapiCancelacion.ts";
import { jsonResponse } from "../_shared/response.ts";

export interface ReqBody {
  nota_credito_id?: string;
  motivo?: string;
  sustituye_uuid?: string;
}

export interface NcRow {
  id: string;
  organization_id: string;
  facturapi_id: string | null;
  estado: string | null;
  ambiente?: FacturapiAmbiente | null;
}

export type CtxResult =
  | { ok: false; response: Response }
  | { ok: true; nc: NcRow & { facturapi_id: string }; sustituyeFacturapiId?: string };

const MOTIVOS_VALIDOS = MOTIVOS_CANCELACION_SAT;

export function validateRequest(req: Request, body: ReqBody): Response | null {
  if (req.method !== "POST") return jsonResponse({ error: "method_not_allowed" }, 405);
  if (!body.nota_credito_id) return jsonResponse({ error: "nota_credito_id_required" }, 400);
  if (!body.motivo || !MOTIVOS_VALIDOS.has(body.motivo)) {
    return jsonResponse({ error: "motivo_invalido", message: "Motivo SAT requerido (01-04)." }, 400);
  }
  if (body.motivo === "01" && !body.sustituye_uuid) {
    return jsonResponse({ error: "sustituye_uuid_required", message: "El motivo 01 requiere UUID de sustitución." }, 400);
  }
  return null;
}

async function cargarNc(supabase: SupabaseClient, id: string, usuarioId: string): Promise<CtxResult> {
  const { data, error } = await supabase
    .from("factura_notas_credito")
    .select("id, organization_id, facturapi_id, estado, ambiente")
    .eq("id", id)
    .is("deleted_at", null)
    .maybeSingle();
  const nc = data as NcRow | null;
  if (error || !nc) return { ok: false, response: jsonResponse({ error: "nota_credito_not_found" }, 404) };
  const autorizado = await authorizeOrgRole(supabase, usuarioId, nc.organization_id, ROLES_EMISOR_FISCAL);
  if (!autorizado) return { ok: false, response: jsonResponse({ error: "forbidden" }, 403) };
  if (typeof nc.facturapi_id !== "string" || !nc.facturapi_id || nc.facturapi_id.startsWith("PENDING:")) {
    return { ok: false, response: jsonResponse({ error: "no_timbrada" }, 409) };
  }
  if (nc.estado === "Cancelada") {
    return {
      ok: false,
      response: jsonResponse({ error: "ya_cancelada", message: "Esta nota de crédito ya está cancelada." }, 409),
    };
  }
  return { ok: true, nc: { ...nc, facturapi_id: nc.facturapi_id } };
}

/**
 * Ola 4 · N4: FacturAPI espera el facturapi_id (ObjectId) de la NC sustituta
 * en `substitution`, NO el UUID SAT. La UI captura el UUID; aquí se resuelve
 * contra las NC timbradas de ESTA organización.
 */
async function resolverSustituta(
  supabase: SupabaseClient,
  nc: NcRow,
  uuidFiscal: string,
): Promise<{ ok: true; facturapiId: string } | { ok: false; response: Response }> {
  let query = supabase
    .from("factura_notas_credito")
    .select("id, facturapi_id")
    .eq("organization_id", nc.organization_id)
    .eq("uuid_fiscal", uuidFiscal)
    .neq("id", nc.id)
    .is("deleted_at", null)
    .in("estado", ["Timbrada", "Aplicada"]);
  if (nc.ambiente) query = query.eq("ambiente", nc.ambiente);
  const { data } = await query.maybeSingle();
  const facturapiId = (data as { facturapi_id?: string | null } | null)?.facturapi_id;
  if (!facturapiId || facturapiId.startsWith("PENDING:")) {
    return {
      ok: false,
      response: jsonResponse({
        error: "sustituta_no_encontrada",
        message: "No hay una nota de crédito vigente con ese UUID en el ambiente de la nota original.",
      }, 422),
    };
  }
  return { ok: true, facturapiId };
}

export async function preloadCancelContext(
  supabase: SupabaseClient,
  body: ReqBody,
  usuarioId: string,
): Promise<CtxResult> {
  const cargada = await cargarNc(supabase, body.nota_credito_id!, usuarioId);
  if (!cargada.ok) return cargada;
  const { nc } = cargada;

  if (body.motivo !== "01") return { ok: true, nc };

  const sustituta = await resolverSustituta(supabase, nc, body.sustituye_uuid!);
  if (!sustituta.ok) return { ok: false, response: sustituta.response };
  return { ok: true, nc, sustituyeFacturapiId: sustituta.facturapiId };
}
