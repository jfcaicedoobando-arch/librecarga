/**
 * facturapi-cancelar-rep — Cancela un REP (Complemento de Pagos) emitido en Facturapi.
 *
 * Entrada: { pago_id: string, motivo: '01'|'02'|'03'|'04', sustituye_uuid?: string }
 * v13.91.0
 */
import { createClient } from "npm:@supabase/supabase-js@2.119.2";
import { buildCors, handlePreflightStrict } from "../_shared/cors.ts";
import { wrapEdgeHandler } from "../_shared/sentry.ts";

import { resolveFacturapiKey } from "../_shared/facturapiAuth.ts";
import { exigirInvoices } from "../_shared/facturapiSdk.ts";
import { authorizeOrgRole, ROLES_COBRANZA_FISCAL } from "../_shared/auth.ts";
import { getFacturapiClient, describeFacturapiError, withFacturapiTimeout, FacturapiTimeoutError, FACTURAPI_CANCEL_TIMEOUT_MS } from "../_shared/facturapiClient.ts";
import { registrarBitacoraEdge } from "../_shared/bitacora.ts";
import { jsonResponse, makeJson } from "../_shared/response.ts";
import { marcarTimeoutCancelacionRep } from "./timeoutCancelacionRep.ts";
import { resolverResultadoCancelacionRep, type FapiCancelResponse } from "./resultadoCancelacion.ts";
import { esFalloCancelacionIncierto } from "../_shared/facturapiErrorClasificacion.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
// La resolución de la API key es por organización vía SDK (v13.136.4).
// Paso 15: no existe key global; sin credencial propia la org falla con 412.
void resolveFacturapiKey;

const MOTIVOS_VALIDOS = new Set(["01", "02", "03", "04"]);

// Ola 13 · R4P-01 (retiro): se retiró la bandera de sustitución 01 del REP
// archivado — el SAT no admite re-cancelar un CFDI cancelado. La trazabilidad
// del REP archivado la mantiene facturapi-emitir-rep (claimRep) y el XML del
// REP nuevo.
interface ReqBody { pago_id?: string; motivo?: string; sustituye_uuid?: string }

// eslint-disable-next-line complexity
Deno.serve(wrapEdgeHandler("facturapi-cancelar-rep", async (req) => {
  // EF-10: endpoints con JWT usan CORS de whitelist (guía _shared/cors.ts).
  const preflight = handlePreflightStrict(req);
  if (preflight) return preflight;
  const json = makeJson(req);
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const authHeader = req.headers.get("Authorization");
  if (!authHeader) return json({ error: "unauthorized" }, 401);

  const supabase = createClient(SUPABASE_URL, SERVICE_KEY, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false },
  });
  const { data: userData, error: uErr } = await supabase.auth.getUser();
  if (uErr || !userData.user) return json({ error: "unauthorized" }, 401);

  const body = (await req.json().catch(() => ({}))) as ReqBody;
  if (!body.pago_id) return json({ error: "pago_id_required" }, 400);
  if (!body.motivo || !MOTIVOS_VALIDOS.has(body.motivo)) {
    return json({ error: "motivo_invalido", message: "Motivo debe ser 01, 02, 03 o 04." }, 400);
  }
  if (body.motivo === "01" && !body.sustituye_uuid) {
    return json({ error: "sustituye_uuid_requerido", message: "Motivo 01 requiere sustituye_uuid del REP nuevo." }, 400);
  }

  const { data: pago, error: pErr } = await supabase
    .from("pagos_factura")
    .select("id, organization_id, facturapi_rep_id, estado_rep, uuid_rep, rep_cancellation_status, ambiente")
    .eq("id", body.pago_id)
    .is("deleted_at", null)
    .maybeSingle();
  if (pErr || !pago) return json({ error: "pago_not_found" }, 404);
  if (!pago.facturapi_rep_id || pago.facturapi_rep_id.startsWith("PENDING:")) return json({ error: "no_timbrado_rep" }, 409);
  if (pago.estado_rep === "Cancelado") return json({ error: "ya_cancelado" }, 409);
  if (!(await authorizeOrgRole(supabase, userData.user.id, pago.organization_id, ROLES_COBRANZA_FISCAL))) {
    return json({ error: "forbidden" }, 403);
  }
  // Idempotencia: una pantalla desactualizada puede permitir un segundo clic.
  // No se vuelve a llamar al proveedor fiscal ni se reporta como error.
  if (["pending", "verifying"].includes((pago.rep_cancellation_status ?? "").toLowerCase())) {
    return json({
      ok: true,
      pending: true,
      cancellation_status: pago.rep_cancellation_status,
      message: "La solicitud de cancelación del REP ya está en verificación ante el SAT.",
    });
  }

  // Ola 4 · N5: FacturAPI espera el facturapi_id (ObjectId) del REP
  // sustituto en `substitution`, NO el UUID SAT (mismo patrón que
  // resolveSustitutaSnapshot de facturapi-cancelar). La UI captura el UUID;
  // aquí lo resolvemos al REP timbrado de ESTA organización.
  let sustituyeFacturapiId: string | undefined;
  const objetivoFacturapiId: string = pago.facturapi_rep_id as string;
  if (body.motivo === "01") {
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
      return json({
        error: "sustituto_no_encontrado",
        message: "No hay un REP timbrado con ese UUID en esta organización. Timbra primero el REP sustituto.",
      }, 422);
    }
    sustituyeFacturapiId = sustituto.facturapi_rep_id as string;
  }

  const ambiente = pago.ambiente === "sandbox" || pago.ambiente === "live" ? pago.ambiente : undefined;
  const resolved = await getFacturapiClient(supabase, pago.organization_id, ambiente);
  if (!resolved.ok) return json({ error: resolved.data.error, message: resolved.data.message }, resolved.data.status);
  const facturapi = resolved.data.client;

  let cancelResp: FapiCancelResponse;
  try {
    // Ola 4 · N5: `substitution` lleva el ObjectId del sustituto, no el UUID.
    const cancelPayload: { motive: string; substitution?: string } = { motive: body.motivo };
    if (sustituyeFacturapiId) cancelPayload.substitution = sustituyeFacturapiId;
    // EF-05: timeout defensivo — el webhook/cron reconcilian el estado real.
    cancelResp = await withFacturapiTimeout(
      "invoices.cancel",
      exigirInvoices(facturapi, "cancel").cancel(objetivoFacturapiId, cancelPayload),
      FACTURAPI_CANCEL_TIMEOUT_MS,
    ) as FapiCancelResponse;
  } catch (err) {
    if (err instanceof FacturapiTimeoutError) {
      // R3EF-01: marcar verifying para que el cron adopte la fila (patrón REF-01).
      const marca = await marcarTimeoutCancelacionRep({
        supabase,
        pagoId: pago.id,
        organizationId: pago.organization_id,
        usuarioId: userData.user.id,
        usuarioEmail: userData.user.email,
        motivo: body.motivo,
        op: err.op,
        timeoutMs: err.timeoutMs,
      });
      // v13.821.6 (P1-2) — Si `verifying` quedó persistido, la solicitud está
      // ACEPTADA con resultado incierto: el cron y "Actualizar estado" la
      // resuelven. Responder 504 comunicaba un fallo definitivo e invitaba a
      // reintentar, lo cual es inseguro.
      if (marca.persisted) {
        return json(
          {
            ok: true,
            pending: true,
            uncertain: true,
            cancellation_status: marca.cancellationStatus,
            message:
              "La solicitud fue enviada, pero FacturApi tardó en confirmar. Estamos verificando el estado del REP; no vuelvas a cancelarlo.",
          },
          202,
        );
      }
      // Sin `verifying` persistido nadie reconciliará: error observable.
      return json(
        {
          error: "facturapi_timeout",
          op: err.op,
          timeout_ms: err.timeoutMs,
          persisted: false,
          message: err.message,
        },
        504,
      );
    }
    const { status, detail } = describeFacturapiError(err);
    if (esFalloCancelacionIncierto(status)) {
      const marca = await marcarTimeoutCancelacionRep({
        supabase: createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } }),
        pagoId: pago.id,
        organizationId: pago.organization_id,
        usuarioId: userData.user.id,
        usuarioEmail: userData.user.email,
        motivo: body.motivo!,
        op: "invoices.cancel",
        timeoutMs: 0,
      });
      if (marca.persisted) {
        return json({
          ok: true,
          pending: true,
          uncertain: true,
          cancellation_status: marca.cancellationStatus,
          message:
            "La solicitud fue enviada, pero FacturApi devolvió un error transitorio. Estamos verificando el estado del REP; no vuelvas a cancelarlo.",
        }, 202);
      }
    }
    await registrarBitacoraEdge(supabase, {
      organizationId: pago.organization_id,
      usuarioId: userData.user.id,
      usuarioEmail: userData.user.email,
      modulo: "facturacion",
      accion: "facturapi_rep_cancelar_failed",
      entidadId: pago.id,
      detalles: { status, response: detail },
    });
    const message = typeof detail?.message === "string" && detail.message.length > 0
      ? detail.message
      : `FacturApi respondió ${status}`;
    return json({ error: "facturapi_error", status, message }, 502);
  }

  return await resolverResultadoCancelacionRep({
    supabase: createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } }),
    json,
    pagoId: pago.id,
    facturapiId: objetivoFacturapiId,
    organizationId: pago.organization_id,
    usuarioId: userData.user.id,
    usuarioEmail: userData.user.email,
    motivo: body.motivo,
    sustituyeUuid: body.sustituye_uuid,
    cancelResp,
  });
}));
