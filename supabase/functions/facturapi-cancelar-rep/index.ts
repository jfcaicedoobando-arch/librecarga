// Cancelación ordinaria o sustitución fiscal en dos confirmaciones, sobre el mismo cobro.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.120.1";
import { buildCors, handlePreflightStrict } from "../_shared/cors.ts";
import { wrapEdgeHandler } from "../_shared/sentry.ts";
import { resolveFacturapiKey } from "../_shared/facturapiAuth.ts";
import { exigirInvoices } from "../_shared/facturapiSdk.ts";
import { authenticateOrRespond, authorizeOrgRole, ROLES_COBRANZA_FISCAL } from "../_shared/auth.ts";
import { describeFacturapiError, getFacturapiClient, withFacturapiTimeout, FacturapiTimeoutError, FACTURAPI_CANCEL_TIMEOUT_MS, type FacturapiClient } from "../_shared/facturapiClient.ts";
import { MOTIVOS_CANCELACION_SAT, manejarFalloCancelacionFacturapi } from "../_shared/facturapiCancelacion.ts";
import { sustituirRep } from "../_shared/sustitucionRep/sustitucion.ts";
import { historialRep } from "./historial.ts";
import { estadosRep } from "./estados.ts";
import { buscarSustituto } from "./buscarSustituto.ts";
import type { Solicitud } from "../_shared/sustitucionRep/pasosSustitucion.ts";
import { makeJson, withCors } from "../_shared/response.ts";
import { marcarTimeoutCancelacionRep } from "./timeoutCancelacionRep.ts";
import { resolverResultadoCancelacionRep, type FapiCancelResponse } from "./resultadoCancelacion.ts";

void resolveFacturapiKey; // El SDK resuelve la clave por organización y responde 412 si falta su credencial.

interface ReqBody extends Solicitud { uuid_actual?: string; pago_id?: string; motivo?: string; sustituye_uuid?: string }
type JsonFn = (body: unknown, status?: number) => Response;
const ambientePago = (valor: string | null) => valor === "sandbox" || valor === "live" ? valor : undefined;
interface PagoRow {
  id: string;
  updated_at: string;
  rep_cancelado_uuid: string | null;
  rep_cancelado_en: string | null;
  organization_id: string;
  facturapi_rep_id: string | null;
  estado_rep: string | null;
  uuid_rep: string | null;
  rep_cancellation_status: string | null;
  ambiente: string | null;
}

function validarBodyRep(body: ReqBody, json: JsonFn): Response | null {
  if (!body.pago_id) return json({ error: "pago_id_required" }, 400);
  if (body.sustitucion !== undefined) return body.motivo == null ? null : json({ error: "accion_ambigua" }, 400);
  if (body.propuestaMcp !== undefined) return json({ error: "accion_ambigua" }, 400);
  if (!body.motivo || !MOTIVOS_CANCELACION_SAT.has(body.motivo)) {
    return json({ error: "motivo_invalido", message: "Motivo debe ser 01, 02, 03 o 04." }, 400);
  }
  if (body.motivo === "01") return json({ error: "usar_sustitucion", message: "Usa Sustituir REP desde el pago original." }, 409);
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
    .select("id, updated_at, rep_cancelado_uuid, rep_cancelado_en, organization_id, facturapi_rep_id, estado_rep, uuid_rep, rep_cancellation_status, ambiente")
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

async function ejecutarCancelacionRep(params: {
  supabase: SupabaseClient;
  json: JsonFn;
  facturapi: FacturapiClient;
  pago: PagoRow & { facturapi_rep_id: string };
  userId: string;
  userEmail?: string;
  body: ReqBody;
}): Promise<Response> {
  const { supabase, json, facturapi, pago, userId, userEmail, body } = params;
  const objetivoFacturapiId = pago.facturapi_rep_id;
  try {
    const cancelPayload = { motive: body.motivo! };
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
    if ([400, 401, 403, 422].includes(describeFacturapiError(err).status)) {
      await supabase.from("pagos_factura").update({ rep_cancellation_status: pago.rep_cancellation_status })
        .eq("id", pago.id).eq("organization_id", pago.organization_id).eq("facturapi_rep_id", objetivoFacturapiId)
        .eq("rep_cancellation_status", "verifying");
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

const leerBody = async (req: Request): Promise<ReqBody> => (await req.json().catch(() => null)) ?? {};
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
  const body = await leerBody(req);
  if (body.sustitucion === "estados") return estadosRep(auth, body, json);
  if (body.sustitucion === "buscar_sustituto") return buscarSustituto(auth, body, json);
  const invalid = validarBodyRep(body, json);
  if (invalid) return invalid;
  const loaded = await cargarPagoYAutorizar(supabase, auth.userId, body.pago_id!, json);
  if (!loaded.ok) return loaded.response;
  const { pago } = loaded;
  if (body.sustitucion === "historial") return historialRep(supabase, pago, body, json);
  const resolved = await getFacturapiClient(supabase, pago.organization_id, ambientePago(pago.ambiente));
  if (!resolved.ok) return json({ error: resolved.data.error, message: resolved.data.message }, resolved.data.status);

  if (body.sustitucion !== undefined) {
    return sustituirRep({ db: supabase, sdk: resolved.data, actor: auth.userId, id: pago.id, org: pago.organization_id, s: body, json });
  }
  // Una pestaña anterior al canje no puede cancelar el comprobante nuevo.
  if ((pago.rep_cancelado_uuid || body.uuid_actual) && body.uuid_actual !== pago.uuid_rep) {
    return json({ error: "rep_actualizado", message: "Actualiza el pago y revisa el UUID vigente." }, 409);
  }
  // Serializa la operación ordinaria y la sustitución antes de contactar al proveedor.
  const reserva = await supabase.from("pagos_factura").update({ rep_cancellation_status: "verifying" })
    .eq("id", pago.id).eq("organization_id", pago.organization_id).eq("updated_at", pago.updated_at)
    .eq("facturapi_rep_id", pago.facturapi_rep_id).is("deleted_at", null).select("id").single();
  if (reserva.error || !reserva.data) return json({ error: "rep_ocupado",
    message: "El pago cambió o tiene una sustitución en curso. Revisa Sustituir REP." }, 409);

  return withCors(await ejecutarCancelacionRep({
    supabase, json, facturapi: resolved.data.client, pago,
    userId: auth.userId, userEmail: auth.email, body,
  }), cors);
}));
