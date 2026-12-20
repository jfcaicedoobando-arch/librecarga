/**
 * facturapi-consultar — Consulta en vivo el estado de una factura en FacturApi
 * (`GET /v2/invoices/{id}`) y reconcilia la BD local si detecta divergencia.
 *
 * Sólo lectura desde el punto de vista del usuario: no cancela ni timbra.
 * Devuelve un objeto con lo que ve FacturApi (`status`, `cancellation_status`,
 * `canceled_at`, `related_documents`) + lo que tenemos en BD + un flag
 * `divergencia` para que la UI resalte diferencias.
 *
 * Entrada: { factura_id: string }
 */
import { buildCors, handlePreflightStrict } from "../_shared/cors.ts";
import { wrapEdgeHandler, captureEdgeException } from "../_shared/sentry.ts";
import { authenticateOrRespond, authorizeOrgRole, ROLES_CONSULTA_FISCAL } from "../_shared/auth.ts";
import { makeJson, withCors } from "../_shared/response.ts";
import {
  buildResponse,
  computeDivergencias,
  fetchRemote,
  loadFactura,
  reconciliarSiAplica,
  verificarDocumentos,
} from "./reconciliacion.ts";

const RL_CONSULTA = { windowSeconds: 60, max: 10 } as const;

async function checkRateLimitConsulta(
  json: (body: unknown, status?: number) => Response,
  supabase: Parameters<typeof authorizeOrgRole>[0],
  organizationId: string,
): Promise<Response | null> {
  const llave = `facturapi-consultar:${organizationId}`;
  const { data: rl, error: rlErr } = await supabase.rpc("check_ratelimit", {
    p_key: llave,
    p_window_seconds: RL_CONSULTA.windowSeconds,
    p_max: RL_CONSULTA.max,
  });
  if (rlErr) {
    await captureEdgeException(new Error(`check_ratelimit failed: ${rlErr.message}`), {
      fn: "facturapi-consultar",
      status_code: 503,
      extra: { llave },
    });
    return json({ error: "rate_limit_unavailable" }, 503);
  }
  const rlResult = rl as { ok?: boolean; retry_after?: number } | null;
  if (rlResult?.ok === false) {
    return json(
      {
        error: "rate_limited",
        message: "Demasiadas consultas de estatus seguidas. Espera un momento y vuelve a intentarlo.",
      },
      429,
    );
  }
  return null;
}

async function handle(req: Request): Promise<Response> {
  // EF-10: endpoints con JWT usan CORS de whitelist (guía _shared/cors.ts).
  const preflight = handlePreflightStrict(req);
  if (preflight) return preflight;
  const cors = buildCors(req);
  const json = makeJson(req);
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const auth = await authenticateOrRespond(req, json);
  if (auth instanceof Response) return auth;
  const supabase = auth.adminClient;

  const body = (await req.json().catch(() => ({}))) as { factura_id?: string };
  if (!body.factura_id) return json({ error: "factura_id_required" }, 400);

  const loaded = await loadFactura(
    supabase,
    body.factura_id,
    (orgId) => authorizeOrgRole(supabase, auth.userId, orgId, ROLES_CONSULTA_FISCAL),
  );
  if (!loaded.ok) return withCors(loaded.res, cors);
  const factura = loaded.factura;

  const rlResp = await checkRateLimitConsulta(json, supabase, factura.organization_id);
  if (rlResp) return rlResp;

  const fetched = await fetchRemote(supabase, factura);
  if (!fetched.ok) return withCors(fetched.res, cors);
  const remote = fetched.remote;

  const user = { id: auth.userId, email: auth.email };
  const divergencias = computeDivergencias(remote, factura);
  const reconciliada = await reconciliarSiAplica(supabase, factura, remote, divergencias, { ...user, client: auth.anonClient });

  const documental = await verificarDocumentos(supabase, factura, user);
  const todas = [...divergencias, ...documental.divergencias];

  return json({
    ...buildResponse(factura, remote, todas, reconciliada),
    xml: documental.xml,
    reps: documental.reps,
  });
}

Deno.serve(wrapEdgeHandler("facturapi-consultar", handle));
