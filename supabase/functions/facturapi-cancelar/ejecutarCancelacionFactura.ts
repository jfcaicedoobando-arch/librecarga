import { exigirInvoices } from "../_shared/facturapiSdk.ts";
import { authorizeOrgRole, ROLES_EMISOR_FISCAL } from "../_shared/auth.ts";
import { getFacturapiClient, withFacturapiTimeout, FacturapiTimeoutError, FACTURAPI_CANCEL_TIMEOUT_MS, type FacturapiClient } from "../_shared/facturapiClient.ts";
import { validateCancelacionInput, type CancelacionInput } from "./helpers.ts";
import { marcarTimeoutCancelacion } from "./timeoutCancelacion.ts";
import { comprobarSustitucion } from "./comprobarSustitucion.ts";
import {
  handleCancelFailure,
  resolveSustitutaSnapshot,
  runPreflightSustitucion,
} from "./cancelacion.ts";

import {
  handleAceptada,
  handleEstadoDesconocido,
  handlePendiente,
  handleRechazada,
} from "./terminales.ts";

import { interpretarCancelacionFacturapi, type FapiCancelResponse } from "../_shared/facturapiCancellationOutcome.ts";
import type { SupabaseClient, User } from "npm:@supabase/supabase-js@2.120.1";

export async function ejecutarCancelacionFactura(
  rawBody: CancelacionInput & { sustituida_por_factura_id?: string },
  supabase: SupabaseClient,
  usuario: Pick<User, "id" | "email">,
  json: (body: unknown, status?: number) => Response,
  adminClient: SupabaseClient = supabase,
): Promise<Response> {
  const entrada = await resolverEntrada(supabase, rawBody, json);
  if (entrada instanceof Response) return entrada;
  const { candidata, sustituidaPorFacturaId, validated } = entrada;
  const { factura_id, motivo, sustituye_uuid } = validated.data;

  const comprobante = await cargarFactura(supabase, adminClient, usuario.id, {
    factura_id, candidata,
  }, json);
  if (comprobante.error) return comprobante.error;
  const { factura } = comprobante;
  const vinculada = await validarVinculo(adminClient, supabase, factura, candidata, rawBody);
  if ("error" in vinculada) return json(vinculada, 422);
  const { sustituyeFacturapiId } = vinculada;

  const ambiente = factura.ambiente === "sandbox" || factura.ambiente === "live" ? factura.ambiente : undefined;
  const resolved = await getFacturapiClient(adminClient, factura.organization_id, ambiente);
  if (!resolved.ok) return json({ error: resolved.data.error, message: resolved.data.message }, resolved.data.status);
  const facturapi = resolved.data.client;

  // Pre-flight motivo 01: verificar related_documents relación 04.
  if (motivo === "01" && sustituyeFacturapiId) {
    const preflight = await runPreflightSustitucion({
      supabase,
      facturapi: facturapi as { invoices: { retrieve: (id: string) => Promise<unknown> } },
      facturaId: factura_id,
      organizationId: factura.organization_id,
      usuarioId: usuario.id,
      usuarioEmail: usuario.email,
      motivo,
      sustituyeFacturapiId,
      sustituidaPorFacturaId,
    });
    if (preflight) return preflight;
  }

  return await solicitarCancelacion({
    supabase, usuario, json, facturapi, apiKey: resolved.data.apiKey,
    factura_id, organizationId: factura.organization_id, facturapiId: factura.facturapi_id,
    motivo, sustituye_uuid, sustituyeFacturapiId, sustituidaPorFacturaId,
  });
}

type Json = (body: unknown, status?: number) => Response;
async function resolverEntrada(
  supabase: SupabaseClient,
  rawBody: CancelacionInput & { sustituida_por_factura_id?: string },
  json: Json,
) {
  // Si viene `sustituida_por_factura_id`, resolver su UUID SAT y su facturapi_id.
  // FacturApi v2 acepta en `substitution` el `facturapi_id` (ObjectId) o el UUID
  // SAT para motivos 01 y 04; preferimos `facturapi_id` cuando existe.
  const sustituidaPorFacturaId = rawBody.sustituida_por_factura_id ?? null;
  const candidata = sustituidaPorFacturaId ? await resolveSustitutaSnapshot(supabase, sustituidaPorFacturaId) : null;
  if (candidata && !candidata.ok) {
    return json({ error: "sustituta_sin_uuid", message: "La factura sustituta aún no está timbrada." }, 422);
  }
  const sustituyeUuidResuelto = candidata?.uuid ?? rawBody.sustituye_uuid;
  const validated = validateCancelacionInput({ ...rawBody, sustituye_uuid: sustituyeUuidResuelto });
  if (!validated.ok) {
    return json({ error: validated.error, ...(validated.message ? { message: validated.message } : {}) }, 400);
  }
  return { candidata, sustituidaPorFacturaId, validated };
}

type Candidata = Extract<Awaited<ReturnType<typeof resolveSustitutaSnapshot>>, { ok: true }> | null;

async function validarVinculo(
  admin: SupabaseClient,
  supabase: SupabaseClient,
  factura: Parameters<typeof comprobarSustitucion>[1],
  candidata: Candidata,
  solicitud: Parameters<typeof comprobarSustitucion>[3],
) {
  const nueva = candidata ?? (factura.sustituida_por ? await resolveSustitutaSnapshot(supabase, factura.sustituida_por) : null);
  if (!nueva) return { sustituyeFacturapiId: undefined };
  if (!nueva.ok) return { error: "sustituta_sin_uuid", message: "Verifica el timbrado de la sustituta." };
  const bloqueo = await comprobarSustitucion(admin, factura, nueva, solicitud);
  return bloqueo ?? { sustituyeFacturapiId: nueva.facturapiId };
}

async function cargarFactura(
  supabase: SupabaseClient,
  adminClient: SupabaseClient,
  userId: string,
  datos: { factura_id: string; candidata: Candidata },
  json: Json,
) {
  const { factura_id, candidata } = datos;
  const { data: factura, error: fErr } = await supabase
    .from("facturas")
    .select("id, facturapi_id, organization_id, estado, deleted_at, ambiente, sustituida_por, uuid_fiscal, cliente_id, moneda")
    .eq("id", factura_id)
    .maybeSingle();
  if (fErr || !factura) return { error: json({ error: "factura_not_found" }, 404) };
  if (!(await authorizeOrgRole(adminClient, userId, factura.organization_id, ROLES_EMISOR_FISCAL))) {
    return { error: json({ error: "forbidden" }, 403) };
  }
  if (factura.deleted_at) return { error: json({ error: "factura_eliminada", message: "La factura fue eliminada." }, 404) };
  if (!factura.facturapi_id || factura.facturapi_id.startsWith("PENDING:")) return { error: json({ error: "no_timbrada" }, 409) };
  // Ola 4 · N38: la sustituta debe pertenecer a la MISMA organización que la
  // factura a cancelar — sin este guard se grababa `sustituida_por`
  // cross-tenant y el pre-flight consultaba un ObjectId ajeno.
  if (candidata && candidata.organizationId !== factura.organization_id) {
    return { error: json({ error: "sustituta_otra_org", message: "La factura sustituta pertenece a otra organización." }, 422) };
  }
  if (candidata && factura.ambiente && candidata.ambiente !== factura.ambiente) {
    return { error: json({ error: "sustituta_otro_ambiente", message: "La factura sustituta debe estar timbrada en el ambiente de la original." }, 422) };
  }

  return { factura: { ...factura, facturapi_id: factura.facturapi_id } };
}

async function solicitarCancelacion(params: {
  supabase: SupabaseClient;
  usuario: Pick<User, "id" | "email">;
  json: Json;
  facturapi: FacturapiClient;
  apiKey: string;
  factura_id: string;
  organizationId: string;
  facturapiId: string;
  motivo: string;
  sustituye_uuid?: string;
  sustituyeFacturapiId?: string;
  sustituidaPorFacturaId: string | null;
}): Promise<Response> {
  const { supabase, usuario, json, facturapi, apiKey, factura_id, organizationId, facturapiId,
    motivo, sustituye_uuid, sustituyeFacturapiId, sustituidaPorFacturaId } = params;
  // FacturApi devuelve tanto `status` (valid/canceled) como `cancellation_status`
  // (none|verifying|pending|accepted|rejected|expired).
  let cancelResp: FapiCancelResponse;
  try {
    const cancelPayload: { motive: string; substitution?: string } = { motive: motivo };
    const substitution = sustituyeFacturapiId ?? sustituye_uuid;
    if (substitution) cancelPayload.substitution = substitution;
    // EF-05: timeout defensivo (guía facturapiClient.ts "Envuelve TODA llamada
    // al SDK"). En timeout el cron reconciliar-cancelaciones sincroniza el
    // estado real de la factura.
    cancelResp = await withFacturapiTimeout(
      "invoices.cancel",
      exigirInvoices(facturapi, "cancel").cancel(facturapiId, cancelPayload),
      FACTURAPI_CANCEL_TIMEOUT_MS,
    ) as FapiCancelResponse;
  } catch (err) {
    if (err instanceof FacturapiTimeoutError) {
      // REF-01: dejar la fila en `verifying` para que el cron la reconcilie.
      const marca = await marcarTimeoutCancelacion({
        supabase,
        facturaId: factura_id,
        organizationId,
        usuarioId: usuario.id,
        usuarioEmail: usuario.email,
        motivo,
        op: err.op,
        timeoutMs: err.timeoutMs,
      });
      // v13.821.6 — Si el estado quedó persistido como pending/verifying, la
      // solicitud está ACEPTADA con resultado incierto: el cron y "Verificar
      // estatus" la resuelven. Responder 504 hacía que la UI comunicara un
      // fallo definitivo y ofreciera reintentar, lo cual es inseguro.
      if (marca.persisted) {
        return json(
          {
            ok: true,
            pending: true,
            uncertain: true,
            cancellation_status: marca.cancellationStatus,
            message:
              "La solicitud fue enviada, pero FacturApi tardó en confirmar. Estamos verificando el estado; no vuelvas a cancelarla.",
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

    return await handleCancelFailure({
      err,
      supabase,
      facturaId: factura_id,
      organizationId,
      usuarioId: usuario.id,
      usuarioEmail: usuario.email,
      motivo,
    });
  }

  const { cancellationStatus, invoiceStatus, aceptada, pendiente, rechazada } = interpretarCancelacionFacturapi(cancelResp);
  const esSustitucion = motivo === "01" && !!sustituidaPorFacturaId;
  const nowIso = new Date().toISOString();
  const baseCtx = {
    supabase,
    facturaId: factura_id,
    organizationId,
    usuarioId: usuario.id,
    usuarioEmail: usuario.email,
    motivo,
    esSustitucion,
    sustituidaPorFacturaId,
  };

  if (rechazada) return await handleRechazada({ ...baseCtx, cancellationStatus });
  if (pendiente) return await handlePendiente({ ...baseCtx, cancellationStatus, nowIso });
  if (!aceptada) return await handleEstadoDesconocido({ ...baseCtx, cancellationStatus, invoiceStatus });

  return await handleAceptada({
    ...baseCtx,
    nowIso,
    facturapiId,
    apiKey,
    sustituyeUuid: sustituye_uuid,
    cancelStatusHint: cancelResp.status,
  });
}
