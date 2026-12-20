/**
 * facturapi-enviar-email — Envía el CFDI (factura o REP) por email al cliente
 * a través de FacturApi. FacturApi adjunta el PDF + XML automáticamente.
 *
 * Entrada (POST):
 *   { factura_id?: string, pago_id?: string, email?: string }
 *
 * Salida: { ok: true, enviado_a: string } o error normalizado.
 */
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.120.1";
import { handlePreflightStrict } from "../_shared/cors.ts";
import { captureEdgeException, wrapEdgeHandler } from "../_shared/sentry.ts";
import {
  resolveFacturapiKey,
  facturapiResolverClient,
  FACTURAPI_BASE,
  basicAuthHeader,
  type FacturapiAmbiente,
} from "../_shared/facturapiAuth.ts";
import { authenticateOrRespond, authorizeOrgRole, ROLES_CONSULTA_FISCAL } from "../_shared/auth.ts";
import { resolverDestinatarioAutorizado } from "./destinatarioAutorizado.ts";
import { registrarBitacoraEdge } from "../_shared/bitacora.ts";
import { makeJson } from "../_shared/response.ts";

interface ReqBody {
  factura_id?: string;
  pago_id?: string;
  nota_credito_id?: string;
  email?: string;
}

interface Target {
  facturapiId: string;
  organizationId: string;
  ambiente: FacturapiAmbiente | undefined;
  clienteId: string;
  tipo: "factura" | "rep" | "nota_credito";
  entidadId: string;
}

function normalizarAmbiente(valor: unknown): FacturapiAmbiente | undefined {
  return valor === "sandbox" || valor === "live" ? valor : undefined;
}

const TIMBRADO_PENDIENTE_RESP: ResolvedT = {
  ok: false,
  status: 409,
  body: {
    error: "timbrado_pendiente",
    message: "El comprobante aún está en proceso de timbrado.",
  },
};

type SbClient = SupabaseClient;

type ResolvedT =
  | { ok: true; data: Target }
  | { ok: false; status: number; body: unknown };

async function resolveFromNc(
  supabase: SbClient, id: string,
  puedeAcceder: (orgId: string) => Promise<boolean>,
): Promise<ResolvedT> {
  const { data: nc, error } = await supabase
    .from("factura_notas_credito")
    .select("facturapi_id, organization_id, factura_id, ambiente")
    .eq("id", id)
    .is("deleted_at", null)
    .maybeSingle();
  if (error || !nc) return { ok: false, status: 404, body: { error: "nota_credito_not_found" } };
  if (!(await puedeAcceder(nc.organization_id as string))) return { ok: false, status: 403, body: { error: "forbidden" } };
  const ncId = nc.facturapi_id as string | null;
  if (!ncId) return { ok: false, status: 422, body: { error: "nc_no_timbrada" } };
  if (ncId.startsWith("PENDING:")) return TIMBRADO_PENDIENTE_RESP;
  const { data: fact, error: factErr } = await supabase
    .from("facturas")
    .select("cliente_id")
    .eq("id", nc.factura_id as string)
    .is("deleted_at", null)
    .maybeSingle();
  if (factErr) return { ok: false, status: 503, body: { error: "db_unavailable" } };
  if (!fact) return { ok: false, status: 404, body: { error: "factura_not_found" } };
  return { ok: true, data: {
    facturapiId: ncId, organizationId: nc.organization_id as string,
    ambiente: normalizarAmbiente(nc.ambiente),
    clienteId: (fact.cliente_id as string) ?? "", tipo: "nota_credito", entidadId: id,
  } };
}

async function resolveFromPago(
  supabase: SbClient, id: string,
  puedeAcceder: (orgId: string) => Promise<boolean>,
): Promise<ResolvedT> {
  const { data: pago, error } = await supabase
    .from("pagos_factura")
    .select("facturapi_rep_id, organization_id, factura_id, ambiente")
    .eq("id", id)
    .is("deleted_at", null)
    .maybeSingle();
  if (error || !pago) return { ok: false, status: 404, body: { error: "pago_not_found" } };
  if (!(await puedeAcceder(pago.organization_id as string))) return { ok: false, status: 403, body: { error: "forbidden" } };
  const repId = pago.facturapi_rep_id as string | null;
  if (!repId) return { ok: false, status: 422, body: { error: "rep_no_timbrado" } };
  if (repId.startsWith("PENDING:")) return TIMBRADO_PENDIENTE_RESP;
  const { data: fact, error: factErr } = await supabase
    .from("facturas")
    .select("cliente_id")
    .eq("id", pago.factura_id as string)
    .is("deleted_at", null)
    .maybeSingle();
  if (factErr) return { ok: false, status: 503, body: { error: "db_unavailable" } };
  if (!fact) return { ok: false, status: 404, body: { error: "factura_not_found" } };
  return { ok: true, data: {
    facturapiId: repId, organizationId: pago.organization_id as string,
    ambiente: normalizarAmbiente(pago.ambiente),
    clienteId: (fact.cliente_id as string) ?? "", tipo: "rep", entidadId: id,
  } };
}

async function resolveFromFactura(
  supabase: SbClient, id: string,
  puedeAcceder: (orgId: string) => Promise<boolean>,
): Promise<ResolvedT> {
  const { data: factura, error } = await supabase
    .from("facturas")
    .select("facturapi_id, organization_id, cliente_id, ambiente")
    .eq("id", id)
    .is("deleted_at", null)
    .maybeSingle();
  if (error || !factura) return { ok: false, status: 404, body: { error: "factura_not_found" } };
  if (!(await puedeAcceder(factura.organization_id as string))) return { ok: false, status: 403, body: { error: "forbidden" } };
  const fId = factura.facturapi_id as string | null;
  if (!fId) return { ok: false, status: 422, body: { error: "factura_no_timbrada" } };
  if (fId.startsWith("PENDING:")) return TIMBRADO_PENDIENTE_RESP;
  return { ok: true, data: {
    facturapiId: fId, organizationId: factura.organization_id as string,
    ambiente: normalizarAmbiente(factura.ambiente),
    clienteId: factura.cliente_id as string, tipo: "factura", entidadId: id,
  } };
}

async function resolveTarget(
  supabase: SbClient,
  body: ReqBody,
  puedeAcceder: (orgId: string) => Promise<boolean>,
): Promise<ResolvedT> {
  if (body.nota_credito_id) return resolveFromNc(supabase, body.nota_credito_id, puedeAcceder);
  if (body.pago_id) return resolveFromPago(supabase, body.pago_id, puedeAcceder);
  if (body.factura_id) return resolveFromFactura(supabase, body.factura_id, puedeAcceder);
  return { ok: false, status: 400, body: { error: "missing_id", message: "factura_id, pago_id o nota_credito_id requerido" } };
}



const RL_ENVIAR_EMAIL = { windowSeconds: 60, max: 15 } as const;

async function checkRateLimitEmail(
  json: ReturnType<typeof makeJson>,
  adminClient: SbClient,
  organizationId: string,
): Promise<Response | null> {
  const llave = `facturapi-enviar-email:${organizationId}`;
  const { data: rl, error: rlErr } = await adminClient.rpc("check_ratelimit", {
    p_key: llave, p_window_seconds: RL_ENVIAR_EMAIL.windowSeconds, p_max: RL_ENVIAR_EMAIL.max,
  });
  if (rlErr) {
    await captureEdgeException(new Error(`check_ratelimit failed: ${rlErr.message}`), {
      fn: "facturapi-enviar-email", status_code: 503, extra: { llave },
    });
    return json({ error: "rate_limit_unavailable" }, 503);
  }
  if ((rl as { ok?: boolean } | null)?.ok === false) {
    return json({ error: "rate_limited", message: "Demasiados envíos de CFDI por correo seguidos. Espera un momento." }, 429);
  }
  return null;
}

Deno.serve(wrapEdgeHandler("facturapi-enviar-email", async (req) => {
  // EF-10: endpoints con JWT usan CORS de whitelist (guía _shared/cors.ts).
  const preflight = handlePreflightStrict(req);
  if (preflight) return preflight;
  const json = makeJson(req);
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const auth = await authenticateOrRespond(req, json);
  if (auth instanceof Response) return auth;
  const adminClient = auth.adminClient;

  const body = (await req.json().catch(() => ({}))) as ReqBody;

  const puedeAcceder = (orgId: string) =>
    authorizeOrgRole(adminClient, auth.userId, orgId, ROLES_CONSULTA_FISCAL);
  const target = await resolveTarget(adminClient, body, puedeAcceder);
  if (!target.ok) return json(target.body, target.status);

  const rlResp = await checkRateLimitEmail(json, adminClient, target.data.organizationId);
  if (rlResp) return rlResp;

  const destinatario = await resolverDestinatarioAutorizado({
    supabase: adminClient,
    json,
    userId: auth.userId,
    userEmail: auth.email,
    organizationId: target.data.organizationId,
    clienteId: target.data.clienteId || null,
    emailSolicitado: body.email,
  });
  if (destinatario instanceof Response) return destinatario;
  const { email, emailDistintoSugerido } = destinatario;

  const resolved = await resolveFacturapiKey(
    facturapiResolverClient(adminClient),
    target.data.organizationId,
    target.data.ambiente,
  );
  if (!resolved.ok) return json({ error: resolved.data.error, message: resolved.data.message }, resolved.data.status);

  // FacturApi: tanto facturas como REP usan /invoices/<id>/email
  const url = `${FACTURAPI_BASE}/invoices/${target.data.facturapiId}/email`;
  let fapiRes: Response;
  try {
    fapiRes = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: basicAuthHeader(resolved.data.apiKey),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ email: [email] }),
      signal: AbortSignal.timeout(15_000),
    });
  } catch (err) {
    if (err instanceof DOMException && (err.name === "TimeoutError" || err.name === "AbortError")) {
      return json({
        error: "facturapi_timeout",
        message: "Tiempo de espera agotado al contactar FacturApi (15s).",
      }, 504);
    }
    throw err;
  }

  if (!fapiRes.ok) {
    const detail = await fapiRes.text().catch(() => "");
    await registrarBitacoraEdge(adminClient, {
      organizationId: target.data.organizationId,
      usuarioId: auth.userId,
      usuarioEmail: auth.email,
      modulo: "facturacion",
      accion: "cfdi_envio_failed",
      entidadId: target.data.entidadId,
      detalles: {
        email_enviado: email,
        email_distinto_sugerido: emailDistintoSugerido,
        tipo: target.data.tipo,
        status: fapiRes.status,
        detail,
      },
    });

    const message = fapiRes.status === 404
      ? "CFDI no encontrado en FacturApi (puede estar cancelado)."
      : `FacturApi rechazó el envío (${fapiRes.status}).`;
    return json({ error: "facturapi_error", status: fapiRes.status, message }, 502);
  }

  await registrarBitacoraEdge(adminClient, {
    organizationId: target.data.organizationId,
    usuarioId: auth.userId,
    usuarioEmail: auth.email,
    modulo: "facturacion",
    accion: "cfdi_enviado",
    entidadId: target.data.entidadId,
    detalles: {
      email_enviado: email,
      email_distinto_sugerido: emailDistintoSugerido,
      tipo: target.data.tipo,
    },
  });

  return json({ ok: true, enviado_a: email });
}));
