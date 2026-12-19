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
import { wrapEdgeHandler } from "../_shared/sentry.ts";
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

  const loaded = await loadFactura(supabase, body.factura_id);
  if (!loaded.ok) return withCors(loaded.res, cors);
  const factura = loaded.factura;

  if (!(await authorizeOrgRole(supabase, auth.userId, factura.organization_id, ROLES_CONSULTA_FISCAL))) {
    return json({ error: "forbidden" }, 403);
  }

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
