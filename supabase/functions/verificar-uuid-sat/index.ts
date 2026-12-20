/**
 * verificar-uuid-sat — Consulta el estatus de un CFDI en el servicio público del SAT.
 *
 * Entrada:
 *   { factura_id: string, tipo?: "cxp" | "cxc" }
 *     - "cxp" (default): factura recibida de proveedor (`proveedor_facturas`)
 *     - "cxc" (α.1):     factura emitida al cliente (`facturas`)
 * Salida: { estatus: "Vigente"|"Cancelado"|"No Encontrado"|"Error", raw?: string }
 *
 * Consulta al Web Service público del SAT:
 *   https://consultaqr.facturaelectronica.sat.gob.mx/ConsultaCFDIService.svc
 *
 * El expression es: ?re={RFC_EMISOR}&rr={RFC_RECEPTOR}&tt={TOTAL}&id={UUID}
 * v13.195.0
 */
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.120.1";
import { buildCors, handlePreflightStrict } from "../_shared/cors.ts";
import { wrapEdgeHandler, captureEdgeException } from "../_shared/sentry.ts";
import { jsonResponse as _jsonResponse } from "../_shared/response.ts";
import { authenticateOrRespond, authorizeOrgRole, ROLES_VERIFICACION_SAT } from "../_shared/auth.ts";
import { consultarSat, normalizarRfc, SAT_FETCH_TIMEOUT_MS, type EstatusSat } from "../_shared/satConsulta.ts";
import { patchVerificacionSat } from "../_shared/satBarrido.ts";

const RL_VERIFICAR_UUID = { windowSeconds: 60, max: 30 } as const;

async function checkRateLimitUuid(
  cors: Record<string, string>,
  admin: SupabaseClient,
  orgId: string,
): Promise<Response | null> {
  const llave = `verificar-uuid-sat:${orgId}`;
  const { data: rl, error: rlErr } = await admin.rpc("check_ratelimit", {
    p_key: llave,
    p_window_seconds: RL_VERIFICAR_UUID.windowSeconds,
    p_max: RL_VERIFICAR_UUID.max,
  });
  if (rlErr) {
    await captureEdgeException(new Error(`check_ratelimit failed: ${rlErr.message}`), {
      fn: "verificar-uuid-sat",
      status_code: 503,
      extra: { llave },
    });
    return json(cors, { error: "rate_limit_unavailable" }, 503);
  }
  const rlResult = rl as { ok?: boolean; retry_after?: number } | null;
  if (rlResult?.ok === false) {
    return _jsonResponse(
      { error: "rate_limited", message: "Demasiadas verificaciones ante el SAT seguidas. Espera un momento." },
      429,
      { ...cors, "Retry-After": String(rlResult.retry_after ?? RL_VERIFICAR_UUID.windowSeconds) },
    );
  }
  return null;
}

/**
 * R4EF-04: timeout del SAT ⇒ 504 dedicado; el resto de errores de red ⇒ 502.
 */
function respuestaErrorSat(cors: Record<string, string>, e: unknown): Response {
  const esTimeout = e instanceof DOMException &&
    (e.name === "TimeoutError" || e.name === "AbortError");
  if (esTimeout) {
    return json(cors, { error: "sat_timeout", timeout_ms: SAT_FETCH_TIMEOUT_MS }, 504);
  }
  // Ola 14 · R5EF-03: el detalle de red va al log interno; al cliente sólo el
  // código genérico (política R4EF-01/mensajeSeguro).
  console.error("verificar-uuid-sat sat_unreachable:", (e as Error)?.message ?? e);
  return json(cors, {
    error: "sat_unreachable",
    message: "LC_SAT_NO_DISPONIBLE: No se pudo contactar al SAT. Intenta de nuevo en unos minutos.",
  }, 502);
}

// Alias local con firma (cors, body, status) para conservar los callsites de este handler.
const json = (cors: Record<string, string>, body: unknown, status = 200): Response =>
  _jsonResponse(body, status, cors);

type Tipo = "cxp" | "cxc" | "cxp_nc";

interface CfdiParaVerificar {
  uuid_fiscal: string | null;
  rfc_emisor: string;
  rfc_receptor: string;
  total: number;
  organization_id: string | null;
}

async function fetchOrgRfc(admin: SupabaseClient, orgId: string | null): Promise<string> {
  if (!orgId) return "";
  const { data } = await admin.from("organizations").select("rfc").eq("id", orgId).maybeSingle();
  return normalizarRfc((data as { rfc?: string } | null)?.rfc);
}

function toCfdiParaVerificar(
  uuid_fiscal: string | null,
  rfcEmisor: string,
  rfcReceptor: string,
  total: number,
  organization_id: string | null,
): CfdiParaVerificar {
  return { uuid_fiscal, rfc_emisor: rfcEmisor, rfc_receptor: rfcReceptor, total, organization_id };
}

async function loadFacturaCxp(admin: SupabaseClient, facturaId: string): Promise<{ data: CfdiParaVerificar | null; error: unknown }> {
  const { data, error } = await admin
    .from("proveedor_facturas")
    .select("id, uuid_fiscal, rfc_proveedor, total, organization_id")
    .eq("id", facturaId)
    .is("deleted_at", null)
    .maybeSingle();
  if (error || !data) return { data: null, error };
  const row = data as { uuid_fiscal: string | null; rfc_proveedor: string | null; total: number; organization_id: string | null };
  return {
    data: toCfdiParaVerificar(row.uuid_fiscal, normalizarRfc(row.rfc_proveedor), await fetchOrgRfc(admin, row.organization_id), Number(row.total ?? 0), row.organization_id),
    error: null,
  };
}

async function loadFacturaCxc(admin: SupabaseClient, facturaId: string): Promise<{ data: CfdiParaVerificar | null; error: unknown }> {
  // α.1 — CFDI emitido: emisor = org, receptor = cliente (por rfc_cliente).
  const { data, error } = await admin
    .from("facturas")
    .select("id, uuid_fiscal, rfc_cliente, total, organization_id")
    .eq("id", facturaId)
    .is("deleted_at", null)
    .maybeSingle();
  if (error || !data) return { data: null, error };
  const row = data as { uuid_fiscal: string | null; rfc_cliente: string | null; total: number; organization_id: string | null };
  return {
    data: toCfdiParaVerificar(row.uuid_fiscal, await fetchOrgRfc(admin, row.organization_id), normalizarRfc(row.rfc_cliente), Number(row.total ?? 0), row.organization_id),
    error: null,
  };
}

async function loadNotaCreditoCxp(admin: SupabaseClient, ncId: string): Promise<{ data: CfdiParaVerificar | null; error: unknown }> {
  const { data, error } = await admin
    .from("proveedor_notas_credito")
    .select("id, uuid_fiscal, monto, organization_id, proveedor_factura_id, proveedor_facturas:proveedor_factura_id (rfc_proveedor)")
    .eq("id", ncId)
    .is("deleted_at", null)
    .maybeSingle();
  if (error || !data) return { data: null, error };
  const row = data as {
    uuid_fiscal: string | null;
    monto: number;
    organization_id: string | null;
    proveedor_facturas?: { rfc_proveedor?: string | null } | null;
  };
  return {
    data: toCfdiParaVerificar(row.uuid_fiscal, normalizarRfc(row.proveedor_facturas?.rfc_proveedor), await fetchOrgRfc(admin, row.organization_id), Number(row.monto ?? 0), row.organization_id),
    error: null,
  };
}

function parseTipo(raw?: string): Tipo {
  if (raw === "cxc") return "cxc";
  if (raw === "cxp_nc") return "cxp_nc";
  return "cxp";
}

async function parseBody(req: Request, cors: Record<string, string>): Promise<{ id?: string; tipo?: Tipo; error?: Response }> {
  let body: { factura_id?: string; nc_id?: string; tipo?: string };
  try { body = await req.json(); } catch { return { error: json(cors, { error: "invalid_json" }, 400) }; }
  if (body.nc_id && body.tipo === "cxp_nc") return { id: body.nc_id, tipo: "cxp_nc" };
  if (!body.factura_id) return { error: json(cors, { error: "factura_id_required" }, 400) };
  const tipo: Tipo = parseTipo(body.tipo);
  return { id: body.factura_id, tipo };
}

const CFDI_LOADERS: Record<
  Tipo,
  (admin: SupabaseClient, id: string) => Promise<{ data: CfdiParaVerificar | null; error: unknown }>
> = {
  cxc: loadFacturaCxc,
  cxp_nc: loadNotaCreditoCxp,
  cxp: loadFacturaCxp,
};

const TARGET_TABLES: Record<Tipo, string> = {
  cxc: "facturas",
  cxp_nc: "proveedor_notas_credito",
  cxp: "proveedor_facturas",
};

async function authorizeSatAccess(
  cors: Record<string, string>,
  admin: SupabaseClient,
  userId: string,
  orgId: string,
): Promise<Response | null> {
  try {
    const allowed = await authorizeOrgRole(admin, userId, orgId, ROLES_VERIFICACION_SAT);
    // Uniform 404 avoids a cross-tenant UUID existence oracle (403 vs 404).
    return allowed ? null : json(cors, { error: "factura_not_found" }, 404);
  } catch (e) {
    if (e instanceof Error && e.message.startsWith("503:")) {
      return json(cors, { error: "auth_unavailable", message: e.message.slice(4) }, 503);
    }
    throw e;
  }
}

async function processVerification(
  cors: Record<string, string>,
  admin: SupabaseClient,
  userId: string,
  id: string,
  tipo: Tipo,
): Promise<Response> {
  const { data: fact, error: fErr } = await CFDI_LOADERS[tipo](admin, id);
  if (fErr || !fact) return json(cors, { error: "factura_not_found" }, 404);
  if (!fact.organization_id) return json(cors, { error: "factura_sin_organizacion" }, 422);

  const authErr = await authorizeSatAccess(cors, admin, userId, fact.organization_id);
  if (authErr) return authErr;

  const rlErr = await checkRateLimitUuid(cors, admin, fact.organization_id);
  if (rlErr) return rlErr;

  if (!fact.uuid_fiscal) return json(cors, { error: "uuid_fiscal_missing" }, 422);
  if (!fact.rfc_emisor) return json(cors, { error: "rfc_emisor_missing" }, 422);
  if (!fact.rfc_receptor) return json(cors, { error: "rfc_receptor_missing" }, 422);

  let result: { estatus: EstatusSat; raw: string };
  try {
    result = await consultarSat(
      fact.rfc_emisor,
      fact.rfc_receptor,
      fact.total,
      fact.uuid_fiscal.trim().toUpperCase(),
      { throwOnTimeout: true },
    );
  } catch (e) {
    await captureEdgeException(e, { fn: "verificar-uuid-sat", extra: { id, tipo } });
    return respuestaErrorSat(cors, e);
  }

  const { error: uErr } = await admin
    .from(TARGET_TABLES[tipo])
    .update(patchVerificacionSat(result.estatus, new Date().toISOString()))
    .eq("id", id)
    .eq("organization_id", fact.organization_id)
    .is("deleted_at", null);
  if (uErr) return json(cors, { error: "update_failed" }, 500);

  return json(cors, { estatus: result.estatus, raw: result.raw });
}

Deno.serve(wrapEdgeHandler("verificar-uuid-sat", async (req) => {
  const preflight = handlePreflightStrict(req);
  if (preflight) return preflight;
  const cors = buildCors(req);
  if (req.method !== "POST") return json(cors, { error: "method_not_allowed" }, 405);

  const auth = await authenticateOrRespond(req, (body, status) => json(cors, body, status));
  if (auth instanceof Response) return auth;

  const parsed = await parseBody(req, cors);
  if (parsed.error) return parsed.error;

  return processVerification(cors, auth.adminClient, auth.userId, parsed.id!, parsed.tipo!);
}));
