/**
 * facturapi-emitir-nota-credito — Timbra una Nota de Crédito (CFDI tipo E)
 * en FacturApi, relacionada a la factura original vía UUID.
 *
 * Entrada: { nota_credito_id: string }
 * Salida: { uuid, folio, serie, facturapi_id, pdf_url, xml_url }
 */
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.119.2";
import { buildCors, handlePreflightStrict } from "../_shared/cors.ts";
import { wrapEdgeHandler } from "../_shared/sentry.ts";
import { resolveFacturapiKey } from "../_shared/facturapiAuth.ts";
import { authorizeOrgRole, ROLES_EMISOR_FISCAL } from "../_shared/auth.ts";
import { getFacturapiClient, describeFacturapiError, extractFacturapiMessage, withFacturapiTimeout, FacturapiTimeoutError } from "../_shared/facturapiClient.ts";
import { buildNcPayload, validateNcContext, ncTotalEsCero } from "./helpers.ts";
import { preloadNcContext, buildNcContextFromRows, claimNotaCredito } from "./data.ts";
import { respaldarXmlTimbrado } from "../_shared/respaldarXmlTimbrado.ts";
import { registrarBitacoraEdge } from "../_shared/bitacora.ts";
import { jsonResponse, makeJson } from "../_shared/response.ts";
import { esIdempotencyKeyEnUso } from "../_shared/timbradoPendiente.ts";
import { cuerpoRateLimit, esRateLimitFacturapi } from "../_shared/facturapiRateLimit.ts";
import { esRechazoDefinitivoPreTimbrado } from "../_shared/facturapiErrorClasificacion.ts";
import { MENSAJE_PERFIL_CFDI_ORIGEN, verificarLlaveCfdiOrigen } from "../_shared/perfilCfdiOrigen.ts";
import { calcularTotalesNotaFiscal } from "./cuadreIsr.ts";
import { emitirNotaCreditoIsr } from "./emitirIsr.ts";
import { exigirInvoices, esContratoSdkError, cuerpoContratoSdk } from "../_shared/facturapiSdk.ts";

import { respuestaSiNcPendiente, cuerpoIdempotencyEnUsoNc } from "./pendiente.ts";


const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
void resolveFacturapiKey;

const FACTURAPI_BASE = "https://www.facturapi.io/v2";

interface ReqBody { nota_credito_id?: string }

interface FapiInvoice { id: string; uuid: string; folio_number?: number; folio?: number; series?: string; status?: string }

async function createNcInvoice(
  supabase: SupabaseClient,
  /** Cliente opaco del SDK; lo tipa el adaptador `_shared/facturapiSdk.ts`. */
  facturapi: unknown,
  payload: unknown,
  meta: { organizationId: string; userId: string; userEmail: string | undefined; notaCreditoId: string; claimTag: string },
  releaseClaim: () => Promise<void>,
): Promise<{ ok: true; invoice: FapiInvoice } | { ok: false; body: unknown; status: number }> {
  try {
    // P2-C: el cast del SDK está centralizado en el adaptador tipado.
    const invoices = exigirInvoices(facturapi, "create");
    // Ola 4 · N1: timeout defensivo (patrón FIX-04/32 de facturapi-emitir):
    // si FacturAPI cuelga, devolvemos 504.
    const invoice = await withFacturapiTimeout("invoices.create", invoices.create(payload)) as FapiInvoice;
    return { ok: true, invoice };
  } catch (err) {
    // P2-C: contrato del SDK roto ⇒ no se llamó al PAC. Se conserva el claim y
    // NO se reintenta automáticamente.
    if (esContratoSdkError(err)) {
      const r = cuerpoContratoSdk(err, meta.claimTag);
      return { ok: false, body: r.body, status: r.status };
    }
    if (err instanceof FacturapiTimeoutError) {
      // EF-02 (auditoría): en timeout NO liberamos el claim — si FacturAPI sí
      // timbró, recuperar-claim lo promueve por external_id; si no timbró, lo
      // libera pasado el umbral (MIN_EDAD_MINUTOS). Liberarlo aquí perdía la
      // correlación y el reintento duplicaba la NC.
      await registrarBitacoraEdge(supabase, {
        organizationId: meta.organizationId,
        usuarioId: meta.userId,
        usuarioEmail: meta.userEmail,
        modulo: "facturacion",
        accion: "facturapi_nc_emitir_timeout",
        entidadId: meta.notaCreditoId,
        detalles: { op: err.op, timeout_ms: err.timeoutMs },
      });
      return { ok: false, body: { error: "facturapi_timeout", message: `${err.message}. No reintentes el timbrado: usa 'Recuperar timbrado' para sincronizar el intento en curso.`, timeout_ms: err.timeoutMs }, status: 504 };
    }
    const { status, detail } = describeFacturapiError(err);
    // P0-B.4: llave de idempotencia en uso ⇒ reconciliar, jamás crear otra NC.
    if (esIdempotencyKeyEnUso(detail, status)) {
      const r = cuerpoIdempotencyEnUsoNc(meta.claimTag);
      return { ok: false, body: r.body, status: r.status };
    }
    // P2-B: 429 = tope de peticiones antes de timbrar. Se libera el claim para
    // un reintento MANUAL y se responde con la espera sugerida; el ERP nunca
    // reintenta solo (evita notas de crédito duplicadas).
    if (esRateLimitFacturapi(status, detail)) {
      await releaseClaim();
      await registrarBitacoraEdge(supabase, {
        organizationId: meta.organizationId,
        usuarioId: meta.userId,
        usuarioEmail: meta.userEmail,
        modulo: "facturacion",
        accion: "facturapi_nc_rate_limited",
        entidadId: meta.notaCreditoId,
        detalles: {
          status, retry_after_segundos: detail.retryAfterSegundos ?? null,
          request_id: detail.requestId ?? null, log_id: detail.logId ?? null,
        },
      });
      return { ok: false, body: cuerpoRateLimit(detail), status: 429 };
    }
    const definitivo = esRechazoDefinitivoPreTimbrado(status, detail);
    if (definitivo) {
      await releaseClaim();
    }

    await registrarBitacoraEdge(supabase, {
      organizationId: meta.organizationId,
      usuarioId: meta.userId,
      usuarioEmail: meta.userEmail,
      modulo: "facturacion",
      accion: definitivo ? "facturapi_nc_emitir_failed" : "facturapi_nc_emitir_uncertain",
      entidadId: meta.notaCreditoId,
      detalles: { status, response: detail, claim_retained: !definitivo },
    });
    const message = definitivo
      ? extractFacturapiMessage(detail, status)
      : "No pudimos confirmar si FacturApi timbró la nota de crédito. Usa 'Recuperar timbrado' antes de reintentar.";
    return { ok: false, body: { error: definitivo ? "facturapi_error" : "facturapi_uncertain", status, message }, status: definitivo ? 502 : 202 };
  }
}

async function prepararNota(supabase: SupabaseClient, notaId: string, usuarioId: string, json: ReturnType<typeof makeJson>) {
  const pre = await preloadNcContext(supabase, notaId);
  if (!pre.ok) return json(pre.body, pre.status);
  const { nc, factura, cliente, email, referencias, origen } = pre;
  if (!(await authorizeOrgRole(supabase, usuarioId, nc.organization_id, ROLES_EMISOR_FISCAL))) {
    return json({ error: "forbidden" }, 403);
  }

  const resolved = await getFacturapiClient(supabase, nc.organization_id, origen?.ambiente);
  if (!resolved.ok) return json({ error: resolved.data.error, message: resolved.data.message }, resolved.data.status);
  if (origen && !(await verificarLlaveCfdiOrigen(origen, resolved.data))) {
    return json({ error: "perfil_cfdi_origen", message: MENSAJE_PERFIL_CFDI_ORIGEN }, 409);
  }

  const ctx = buildNcContextFromRows(nc, factura, cliente, email, referencias);
  const issues = validateNcContext(ctx);
  if (issues.length > 0) return json({ error: "validation_failed", issues }, 422);
  if (origen && (!nc.updated_at || ctx.uso_cfdi !== "G02" || calcularTotalesNotaFiscal(ctx).total !== Number(nc.monto))) {
    return json({ error: "cuadre_nota_credito", message: "Revisa el uso fiscal y el total de la nota antes de timbrarla." }, 422);
  }

  // Ola 4 · A — una NC en $0 no es timbrable (el SAT la rechaza y en la
  // práctica es captura incompleta). Se valida ANTES del claim y del PAC.
  if (ncTotalEsCero(ctx)) {
    return json({
      error: "nc_total_cero",
      message: "La nota de crédito tiene un total de $0. Revisa los conceptos (cantidad y precio) antes de timbrar.",
    }, 422);
  }
  return { nc, ctx, origen, facturapi: resolved.data };
}

Deno.serve(wrapEdgeHandler("facturapi-emitir-nota-credito", async (req) => {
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
  if (!body.nota_credito_id) return json({ error: "nota_credito_id_required" }, 400);
  const preparado = await prepararNota(supabase, body.nota_credito_id, userData.user.id, json);
  if (preparado instanceof Response) return preparado;
  const { nc, ctx, origen, facturapi } = preparado;

  if (origen && nc.updated_at) {
    const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });
    return emitirNotaCreditoIsr({
      nota: { admin, notaId: nc.id, organizationId: nc.organization_id },
      actor: userData.user.id, updatedAt: nc.updated_at, facturapi, ctx, json,
    });
  }

  // Ola 4 · N1: claim atómico ANTES de timbrar (patrón facturapi-emitir).
  // Se toma DESPUÉS de validar para no tener que liberarlo en el 422.
  // El tag viaja como external_id a FacturAPI para recuperar el CFDI si la
  // edge muere tras timbrar y antes de persistir.
  const claim = await claimNotaCredito(supabase, body.nota_credito_id, nc.updated_at ?? undefined);
  if (!claim.ok) return json(claim.body, claim.status);
  ctx.external_id = claim.claimTag;

  const created = await createNcInvoice(supabase, facturapi.client, buildNcPayload(ctx), {
    organizationId: nc.organization_id,
    userId: userData.user.id,
    userEmail: userData.user.email,
    notaCreditoId: body.nota_credito_id,
    claimTag: claim.claimTag,
  }, claim.release);
  if (!created.ok) return json(created.body, created.status);

  // P0-A: pendiente ⇒ 202, sin marcar Timbrada, sin XML y conservando el claim.
  const pend = await respuestaSiNcPendiente(created.invoice, {
    supabase,
    notaCreditoId: body.nota_credito_id,
    organizationId: nc.organization_id,
    claimTag: claim.claimTag,
    usuarioId: userData.user.id,
    usuarioEmail: userData.user.email,
  });
  if (pend) return json(pend.body, pend.status);

  const persisted = await persistTimbradoNc({
    supabase,
    invoice: created.invoice,
    ctx,
    nc,
    apiKey: facturapi.apiKey,
    ambiente: facturapi.ambiente,
    notaCreditoId: body.nota_credito_id,
    claimTag: claim.claimTag,
    userId: userData.user.id,
    userEmail: userData.user.email,
  });
  if (!persisted.ok) return json(persisted.body, persisted.status);
  return json(persisted.body);
}));

interface PersistNcArgs {
  supabase: SupabaseClient;
  invoice: { id: string; uuid: string; folio_number?: number; folio?: number; series?: string };
  ctx: ReturnType<typeof buildNcContextFromRows>;
  nc: { organization_id: string; factura_id: string };
  apiKey: string;
  ambiente: string;
  notaCreditoId: string;
  claimTag: string;
  userId: string;
  userEmail: string | undefined;
}

async function persistTimbradoNc(args: PersistNcArgs): Promise<{ ok: true; body: unknown } | { ok: false; body: unknown; status: number }> {
  const { supabase, invoice, ctx, nc, apiKey, ambiente, notaCreditoId, claimTag, userId, userEmail } = args;
  const facturapiId = invoice.id;
  const uuid = invoice.uuid;
  const folio = invoice.folio_number ?? invoice.folio ?? 0;
  const serieTimbrada = invoice.series ?? ctx.serie ?? "";
  const pdfUrl = `${FACTURAPI_BASE}/invoices/${facturapiId}/pdf`;
  const xmlUrl = `${FACTURAPI_BASE}/invoices/${facturapiId}/xml`;

  const respaldo = await respaldarXmlTimbrado({
    supabase,
    apiKey,
    facturapiId,
    organizationId: nc.organization_id,
    uuid,
    folder: "notas-credito",
  });

  // v13.213.20 — FacturAPI = source of truth para el folio de la NC.
  // El borrador arranca con `BORRADOR-<ts>`; al timbrar lo sobreescribimos
  // con `<serie><folio>` (mismo formato que facturas, sin separador).
  const folioFinal = `${serieTimbrada}${folio}`;

  const { error: updErr, data: updRow } = await supabase
    .from("factura_notas_credito")
    .update({
      folio: folioFinal,
      facturapi_id: facturapiId,
      facturapi_claim_at: null,
      // P0 correctivo: limpiar cualquier intento pendiente heredado.
      facturapi_pendiente_id: null,
      facturapi_pendiente_at: null,
      uuid_fiscal: uuid,
      folio_fiscal: folio,
      serie: serieTimbrada,
      pdf_url: pdfUrl,
      xml_url: xmlUrl,
      xml_backup_path: respaldo.path,
      estado: "Timbrada",
      ambiente,
      timbrado_en: new Date().toISOString(),
      timbrado_por: userId,
    })
    .eq("id", notaCreditoId)
    // Ola 4 · N1: persistir sólo si seguimos poseyendo el claim — evita
    // pisar el facturapi_id de otro timbrado concurrente.
    .eq("facturapi_id", claimTag)
    .select("id")
    .maybeSingle();
  if (updErr) return { ok: false, body: { error: "db_update_failed", detail: updErr.message }, status: 500 };
  if (!updRow) return { ok: false, body: { error: "claim_perdido", message: "El claim de timbrado se perdió; verifica el estado en Facturapi.", facturapi_id: facturapiId, uuid }, status: 409 };

  await registrarBitacoraEdge(supabase, {
    organizationId: nc.organization_id,
    usuarioId: userId,
    usuarioEmail: userEmail,
    modulo: "facturacion",
    accion: "facturapi_nc_emitida",
    entidadId: notaCreditoId,
    entidadNombre: folioFinal,
    detalles: {
      uuid, folio, serie: serieTimbrada, folio_final: folioFinal,
      facturapi_id: facturapiId, factura_id: nc.factura_id,
      xml_backup: { status: respaldo.status, path: respaldo.path, error: respaldo.error ?? null },
    },
  });

  return { ok: true, body: { uuid, folio, serie: serieTimbrada, facturapi_id: facturapiId, pdf_url: pdfUrl, xml_url: xmlUrl, xml_backup: respaldo } };
}
