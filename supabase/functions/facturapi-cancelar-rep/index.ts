/**
 * facturapi-cancelar-rep — Cancela un REP (Complemento de Pagos) emitido en Facturapi.
 *
 * Entrada: { pago_id: string, motivo: '01'|'02'|'03'|'04', sustituye_uuid?: string }
 * v13.91.0
 */
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.120.1";
import { buildCors, handlePreflightStrict } from "../_shared/cors.ts";
import { wrapEdgeHandler } from "../_shared/sentry.ts";

import { resolveFacturapiKey } from "../_shared/facturapiAuth.ts";
import { exigirInvoices } from "../_shared/facturapiSdk.ts";
import { authenticateOrRespond, authorizeOrgRole, ROLES_COBRANZA_FISCAL } from "../_shared/auth.ts";
import { getFacturapiClient, withFacturapiTimeout, FacturapiTimeoutError, FACTURAPI_CANCEL_TIMEOUT_MS, type FacturapiClient } from "../_shared/facturapiClient.ts";
import { MOTIVOS_CANCELACION_SAT, manejarFalloCancelacionFacturapi } from "../_shared/facturapiCancelacion.ts";
import { makeJson, withCors } from "../_shared/response.ts";
import { marcarTimeoutCancelacionRep } from "./timeoutCancelacionRep.ts";
import { resolverResultadoCancelacionRep, type FapiCancelResponse } from "./resultadoCancelacion.ts";

// La resolución de la API key es por organización vía SDK (v13.136.4).
// Paso 15: no existe key global; sin credencial propia la org falla con 412.
void resolveFacturapiKey;

// Ola 13 · R4P-01 (retiro): se retiró la bandera de sustitución 01 del REP
// archivado — el SAT no admite re-cancelar un CFDI cancelado. La trazabilidad
// del REP archivado la mantiene facturapi-emitir-rep (claimRep) y el XML del
// REP nuevo.
interface ReqBody { pago_id?: string; motivo?: string; sustituye_uuid?: string }
type JsonFn = (body: unknown, status?: number) => Response;
interface PagoRow {
  id: string;
  organization_id: string;
  facturapi_rep_id: string | null;
  estado_rep: string | null;
  uuid_rep: string | null;
  rep_cancellation_status: string | null;
  ambiente: string | null;
}

function validarBodyRep(body: ReqBody, json: JsonFn): Response | null {
  if (!body.pago_id) return json({ error: "pago_id_required" }, 400);
  if (!body.motivo || !MOTIVOS_CANCELACION_SAT.has(body.motivo)) {
    return json({ error: "motivo_invalido", message: "Motivo debe ser 01, 02, 03 o 04." }, 400);
  }
  if (body.motivo === "01" && !body.sustituye_uuid) {
    return json({ error: "sustituye_uuid_requerido", message: "Motivo 01 requiere sustituye_uuid del REP nuevo." }, 400);
  }
  return null;
}

async function cargarPagoYAutorizar(
  supabase: SupabaseClient,
  userId: string,
  pagoId: string,
  json: JsonFn,
): Promise<{ ok: true; pago: PagoRow & { facturapi_rep_id: string } } | { ok: false; response: Response }> {
  const { data: pago, error: pErr } = await supabase
    .from("pagos_factura")
    .select("id, organization_id, facturapi_rep_id, estado_rep, uuid_rep, rep_cancellation_status, ambiente")
    .eq("id", pagoId)
    .is("deleted_at", null)
    .maybeSingle();
  if (pErr || !pago) return { ok: false, response: json({ error: "pago_not_found" }, 404) };
  if (!(await authorizeOrgRole(supabase, userId, pago.organization_id, ROLES_COBRANZA_FISCAL))) {
    return { ok: false, response: json({ error: "forbidden" }, 403) };
  }
  if (!pago.facturapi_rep_id || pago.facturapi_rep_id.startsWith("PENDING:")) {
    return { ok: false, response: json({ error: "no_timbrado_rep" }, 409) };
  }
  if (pago.estado_rep === "Cancelado") return { ok: false, response: json({ error: "ya_cancelado" }, 409) };
  // Idempotencia: una pantalla desactualizada puede permitir un segundo clic.
  // No se vuelve a llamar al proveedor fiscal ni se reporta como error.
  if (["pending", "verifying"].includes((pago.rep_cancellation_status ?? "").toLowerCase())) {
    return {
      ok: false,
      response: json({
        ok: true,
        pending: true,
        cancellation_status: pago.rep_cancellation_status,
        message: "La solicitud de cancelación del REP ya está en verificación ante el SAT.",
      }),
    };
  }
  return { ok: true, pago: { ...pago, facturapi_rep_id: pago.facturapi_rep_id } };
}

async function resolverSustitutoRep(
  supabase: SupabaseClient,
  pago: PagoRow,
  body: ReqBody,
  json: JsonFn,
): Promise<{ ok: true; sustituyeFacturapiId?: string } | { ok: false; response: Response }> {
  if (body.motivo !== "01") return { ok: true };
  // Ola 4 · N5: FacturAPI espera el facturapi_id (ObjectId) del REP
  // sustituto en `substitution`, NO el UUID SAT (mismo patrón que
  // resolveSustitutaSnapshot de facturapi-cancelar).
  let query = supabase
    .from("pagos_factura")
    .select("id, facturapi_rep_id")
    .eq("organization_id", pago.organization_id)
    .eq("uuid_rep", body.sustituye_uuid!)
    .eq("estado_rep", "Timbrado")
    .neq("id", pago.id)
    .is("deleted_at", null);
  if (pago.ambiente) query = query.eq("ambiente", pago.ambiente);
  const { data: sustituto } = await query.maybeSingle();
  if (!sustituto?.facturapi_rep_id || sustituto.facturapi_rep_id.startsWith("PENDING:")) {
    return {
      ok: false,
      response: json({
        error: "sustituto_no_encontrado",
        message: "No hay un REP timbrado con ese UUID en esta organización. Timbra primero el REP sustituto.",
      }, 422),
    };
  }
  const sustituyeFacturapiId = sustituto.facturapi_rep_id as string;
  return { ok: true, sustituyeFacturapiId };
}

async function ejecutarCancelacionRep(params: {
  supabase: SupabaseClient;
  json: JsonFn;
  facturapi: FacturapiClient;
  pago: PagoRow & { facturapi_rep_id: string };
  userId: string;
  userEmail?: string;
  body: ReqBody;
  sustituyeFacturapiId?: string;
}): Promise<Response> {
  const { supabase, json, facturapi, pago, userId, userEmail, body, sustituyeFacturapiId } = params;
  const objetivoFacturapiId = pago.facturapi_rep_id;
  try {
    // Ola 4 · N5: `substitution` lleva el ObjectId del sustituto, no el UUID.
    const cancelPayload: { motive: string; substitution?: string } = { motive: body.motivo! };
    if (sustituyeFacturapiId) cancelPayload.substitution = sustituyeFacturapiId;
    // EF-05: timeout defensivo — el webhook/cron reconcilian el estado real.
    const cancelResp = await withFacturapiTimeout(
      "invoices.cancel",
      exigirInvoices(facturapi, "cancel").cancel(objetivoFacturapiId, cancelPayload),
      FACTURAPI_CANCEL_TIMEOUT_MS,
    ) as FapiCancelResponse;
    return await resolverResultadoCancelacionRep({
      supabase,
      json,
      pagoId: pago.id,
      facturapiId: objetivoFacturapiId,
      organizationId: pago.organization_id,
      usuarioId: userId,
      usuarioEmail: userEmail,
      motivo: body.motivo!,
      sustituyeUuid: body.sustituye_uuid,
      cancelResp,
    });
  } catch (err) {
    if (err instanceof FacturapiTimeoutError) {
      const marca = await marcarTimeoutCancelacionRep({
        supabase, pagoId: pago.id, organizationId: pago.organization_id,
        usuarioId: userId, usuarioEmail: userEmail, motivo: body.motivo,
        op: err.op, timeoutMs: err.timeoutMs,
      });
      if (marca.persisted) {
        return json({
          ok: true, pending: true, uncertain: true, cancellation_status: marca.cancellationStatus,
          message: "La solicitud fue enviada, pero FacturApi tardó en confirmar. Estamos verificando el estado del REP; no vuelvas a cancelarlo.",
        }, 202);
      }
      return json({
        error: "facturapi_timeout", op: err.op, timeout_ms: err.timeoutMs,
        persisted: false, message: err.message,
      }, 504);
    }
    return await manejarFalloCancelacionFacturapi({
      err,
      supabase,
      organizationId: pago.organization_id,
      usuarioId: userId,
      usuarioEmail: userEmail,
      entidadId: pago.id,
      accionBitacora: "facturapi_rep_cancelar_failed",
      marcarIncierto: () => marcarTimeoutCancelacionRep({
        supabase, pagoId: pago.id, organizationId: pago.organization_id,
        usuarioId: userId, usuarioEmail: userEmail, motivo: body.motivo!,
        op: "invoices.cancel", timeoutMs: 0,
      }),
      mensajeIncierto:
        "La solicitud fue enviada, pero FacturApi devolvió un error transitorio. Estamos verificando el estado del REP; no vuelvas a cancelarlo.",
    });
  }
}

Deno.serve(wrapEdgeHandler("facturapi-cancelar-rep", async (req) => {
  // EF-10: endpoints con JWT usan CORS de whitelist (guía _shared/cors.ts).
  const preflight = handlePreflightStrict(req);
  if (preflight) return preflight;
  const cors = buildCors(req);
  const json = makeJson(req);
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const auth = await authenticateOrRespond(req, json);
  if (auth instanceof Response) return auth;
  const supabase = auth.adminClient;

  const body = (await req.json().catch(() => ({}))) as ReqBody;
  const invalid = validarBodyRep(body, json);
  if (invalid) return invalid;

  const loaded = await cargarPagoYAutorizar(supabase, auth.userId, body.pago_id!, json);
  if (!loaded.ok) return loaded.response;
  const { pago } = loaded;

  const sust = await resolverSustitutoRep(supabase, pago, body, json);
  if (!sust.ok) return sust.response;

  const ambiente = pago.ambiente === "sandbox" || pago.ambiente === "live" ? pago.ambiente : undefined;
  const resolved = await getFacturapiClient(supabase, pago.organization_id, ambiente);
  if (!resolved.ok) return json({ error: resolved.data.error, message: resolved.data.message }, resolved.data.status);

  return withCors(await ejecutarCancelacionRep({
    supabase,
    json,
    facturapi: resolved.data.client,
    pago,
    userId: auth.userId,
    userEmail: auth.email,
    body,
    sustituyeFacturapiId: sust.sustituyeFacturapiId,
  }), cors);
}));
