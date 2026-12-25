/** Emisión al proveedor y clasificación segura de sus respuestas. */
import { describeFacturapiError, extractFacturapiMessage, withFacturapiTimeout, FacturapiTimeoutError } from '../_shared/facturapiClient.ts';
import { registrarBitacoraAutenticada } from '../_shared/bitacora.ts';
import { jsonResponse } from '../_shared/response.ts';
import { esIdempotencyKeyEnUso } from '../_shared/timbradoPendiente.ts';
import { exigirInvoices, esContratoSdkError, cuerpoContratoSdk } from '../_shared/facturapiSdk.ts';
import { esRateLimitFacturapi, respuestaRateLimit } from '../_shared/facturapiRateLimit.ts';
import { esRechazoDefinitivoPreTimbrado } from '../_shared/facturapiErrorClasificacion.ts';
import { respuestaIdempotencyEnUso } from './pendiente.ts';
import type { buildFacturapiPayload } from './helpers.ts';
import type { EmitirInput } from './types.ts';

export interface FapiInvoice { id: string; uuid: string; folio_number?: number; folio?: number; series?: string; status?: string; use?: unknown }

async function handleCreateInvoiceError(
  input: EmitirInput,
  err: unknown,
): Promise<Response> {
  const { supabase, factura, facturaId, user, claim } = input;
  const { status, detail } = describeFacturapiError(err);
  if (esIdempotencyKeyEnUso(detail, status)) {
    return await respuestaIdempotencyEnUso({
      supabase, facturaId, organizationId: factura.organization_id, numero: factura.numero ?? null,
      claimTag: claim.claimTag, usuarioId: user.id, usuarioEmail: user.email,
    });
  }
  if (esRateLimitFacturapi(status, detail)) {
    await claim.release();
    await registrarBitacoraAutenticada(supabase, {
      organizationId: factura.organization_id, usuarioId: user.id, usuarioEmail: user.email, modulo: "facturacion",
      accion: "facturapi_emitir_rate_limited", entidadId: facturaId, entidadNombre: factura.numero ?? "",
      detalles: {
        status, retry_after_segundos: detail.retryAfterSegundos ?? null,
        request_id: detail.requestId ?? null, log_id: detail.logId ?? null,
      },
    });
    return respuestaRateLimit(detail);
  }
  const definitivo = esRechazoDefinitivoPreTimbrado(status, detail);
  if (definitivo) await claim.release();
  await registrarBitacoraAutenticada(supabase, {
    organizationId: factura.organization_id, usuarioId: user.id, usuarioEmail: user.email, modulo: "facturacion",
    accion: definitivo ? "facturapi_emitir_failed" : "facturapi_emitir_uncertain",
    entidadId: facturaId, entidadNombre: factura.numero ?? "",
    detalles: { status, response: detail, claim_retained: !definitivo },
  });
  const message = definitivo
    ? extractFacturapiMessage(detail, status)
    : "No pudimos confirmar si FacturApi timbró la factura. Usa 'Recuperar timbrado' antes de reintentar.";
  return jsonResponse({ error: definitivo ? "facturapi_error" : "facturapi_uncertain", status, message }, definitivo ? 502 : 202);
}

export async function createInvoiceInFacturapi(
  input: EmitirInput,
  payload: ReturnType<typeof buildFacturapiPayload>,
): Promise<FapiInvoice | Response> {
  const { supabase, factura, facturaId, user, claim } = input;
  let facturapi: { invoices: { create: (p: unknown) => Promise<unknown> } };
  try {
    facturapi = { invoices: exigirInvoices(input.facturapi, "create") };
  } catch (err) {
    if (!esContratoSdkError(err)) throw err;
    const r = cuerpoContratoSdk(err, claim.claimTag);
    return jsonResponse(r.body, r.status);
  }

  try {
    return await withFacturapiTimeout("invoices.create", facturapi.invoices.create(payload)) as FapiInvoice;
  } catch (err) {
    if (err instanceof FacturapiTimeoutError) {
      await registrarBitacoraAutenticada(supabase, {
        organizationId: factura.organization_id, usuarioId: user.id, usuarioEmail: user.email, modulo: "facturacion",
        accion: "facturapi_emitir_timeout", entidadId: facturaId, entidadNombre: factura.numero ?? "",
        detalles: { op: err.op, timeout_ms: err.timeoutMs },
      });
      return jsonResponse({
        error: "facturapi_timeout",
        message: `${err.message}. No reintentes el timbrado: usa 'Recuperar timbrado' para sincronizar el intento en curso.`,
        timeout_ms: err.timeoutMs,
      }, 504);
    }
    return await handleCreateInvoiceError(input, err);
  }
}
