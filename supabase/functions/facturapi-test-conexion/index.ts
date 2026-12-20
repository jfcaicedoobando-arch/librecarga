/**
 * facturapi-test-conexion — Verifica que la API key de FacturApi (sandbox o live)
 * para la org actual es válida llamando a `organizations/me` vía REST directo.
 *
 * Multi-tenant: la key se resuelve por `_shared/facturapiAuth.ts` (vault o env).
 * No expone la key al cliente; sólo devuelve `{ ok, ambiente, facturapi_org_id, nombre, is_production_ready, pending_steps }`.
 */
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.120.1";
import { handlePreflightStrict } from "../_shared/cors.ts";
import { basicAuthHeader, FACTURAPI_BASE, resolveFacturapiKey } from "../_shared/facturapiAuth.ts";
import { makeJson } from "../_shared/response.ts";
import { authenticateOrRespond, authorizeOrgRole, ROLES_EMISOR_FISCAL } from "../_shared/auth.ts";
import { captureEdgeException, wrapEdgeHandler } from "../_shared/sentry.ts";
import { esUuid } from "../_shared/uuid.ts";

interface Body {
  organization_id: string;
  ambiente: "sandbox" | "live";
}

async function parseBody(req: Request): Promise<Body | null> {
  try {
    const body = (await req.json()) as Body;
    if (!body?.organization_id || !esUuid(body.organization_id)) return null;
    if (body.ambiente !== "sandbox" && body.ambiente !== "live") return null;
    return body;
  } catch {
    return null;
  }
}

interface CredRow {
  api_key_sandbox_vault_id: string | null;
  api_key_live_vault_id: string | null;
  api_key_sandbox_secret_name: string | null;
  api_key_live_secret_name: string | null;
  facturapi_org_id: string | null;
}

import { parseFacturapiOrg, type FacturapiOrg } from "./organization.ts";

interface FacturapiHttpError extends Error {
  status?: number;
  detail?: unknown;
}

function buildSupabaseLike(sbAdmin: SupabaseClient, cred: CredRow, ambiente: "sandbox" | "live") {
  const fakeRow = { ambiente, ...cred };
  return {
    from: () => ({
      select: () => ({
        eq: () => ({ maybeSingle: () => Promise.resolve({ data: fakeRow, error: null }) }),
      }),
    }),
    rpc: async (fn: string, args: Record<string, unknown>) => {
      const { data, error } = await sbAdmin.rpc(fn, args);
      return { data: typeof data === "string" ? data : null, error };
    },
  };
}

async function authorizeRequest(req: Request, organizationId: string, json: JsonResponder) {
  const auth = await authenticateOrRespond(req, json);
  if (auth instanceof Response) return { ok: false as const, response: auth };
  // FIX C2 (S5-02): probar la API key fiscal exige rol emisor fiscal.
  const allowed = await authorizeOrgRole(auth.adminClient, auth.userId, organizationId, ROLES_EMISOR_FISCAL);
  if (!allowed) return { ok: false as const, response: json({ error: "forbidden" }, 403) };
  return { ok: true as const, adminClient: auth.adminClient };
}

async function readFacturapiDetail(res: Response): Promise<unknown> {
  const text = await res.text();
  if (!text) return { message: res.statusText };
  try {
    const parsed: unknown = JSON.parse(text);
    if (parsed && typeof parsed === "object" && "message" in parsed && typeof parsed.message === "string") {
      return { message: parsed.message };
    }
    return { message: res.statusText };
  } catch {
    return { message: text };
  }
}

function toFacturapiError(res: Response, detail: unknown): FacturapiHttpError {
  const err = new Error("facturapi_http_error") as FacturapiHttpError;
  err.status = res.status;
  err.detail = detail;
  return err;
}

async function fetchFacturapiOrg(apiKey: string, signal: AbortSignal): Promise<FacturapiOrg> {
  const res = await fetch(`${FACTURAPI_BASE}/organizations/me`, {
    headers: { Authorization: basicAuthHeader(apiKey), Accept: "application/json" },
    signal,
  });

  if (!res.ok) {
    const detail = await readFacturapiDetail(res);
    throw toFacturapiError(res, detail);
  }

  return parseFacturapiOrg(await res.json());
}

// REF-08: se eliminó `withTimeout` (rechazaba la promesa a los 15 s pero el
// fetch seguía vivo sin AbortSignal). Ahora el timeout es real:
// `AbortSignal.timeout(15_000)` en runTest aborta la conexión y el
// DOMException resultante se mapea a 504 en errorResponse.

async function loadCredentials(sbAdmin: SupabaseClient, organizationId: string): Promise<
  { ok: true; cred: CredRow | null } | { ok: false; error: string }
> {
  const { data, error } = await sbAdmin
    .from("facturapi_credenciales")
    .select("api_key_sandbox_vault_id, api_key_live_vault_id, api_key_sandbox_secret_name, api_key_live_secret_name, facturapi_org_id")
    .eq("organization_id", organizationId)
    .maybeSingle();
  if (error) {
    console.error("[facturapi-test-conexion] load credentials failed", error.message);
    await captureEdgeException(new Error(`facturapi_credenciales read failed: ${error.message}`), {
      fn: "facturapi-test-conexion",
      status_code: 503,
    });
    return { ok: false, error: "db_unavailable" };
  }
  return { ok: true, cred: data as CredRow | null };
}

async function persistOrgId(
  sbAdmin: SupabaseClient,
  organizationId: string,
  meId: string | undefined,
  currentOrgId: string | null,
) {
  if (!meId || currentOrgId) return;
  const { error } = await sbAdmin
    .from("facturapi_credenciales")
    .update({ facturapi_org_id: meId })
    .eq("organization_id", organizationId);
  // REF-08: no fallar la prueba por esto (es best-effort), pero dejar rastro en
  // logs — antes se ignoraba el error del UPDATE en silencio.
  if (error) console.warn("[facturapi-test-conexion] persist-org-id-failed", { message: error.message });
}

type JsonResponder = ReturnType<typeof makeJson>;

function errorResponse(err: unknown, json: JsonResponder) {
  const e = (err ?? {}) as FacturapiHttpError;
  const status = e.status ?? 502;
  // REF-08: AbortSignal.timeout arroja DOMException TimeoutError (AbortError
  // por robustez); ambos significan "FacturApi no respondió a tiempo".
  const isTimeout =
    (err as Error)?.message === "facturapi_timeout" ||
    (err instanceof DOMException && (err.name === "TimeoutError" || err.name === "AbortError"));
  console.error("[facturapi-test-conexion] facturapi-call-error", {
    status,
    isTimeout,
    detail: e.detail ?? e.message ?? String(err),
  });
  const isAuthError = status === 401 || status === 403;
  // EF-11: propagar el status HTTP real — con 200 los clientes que sólo
  // evalúan response.ok trataban los errores de FacturApi como éxito.
  const httpStatus = isTimeout
    ? 504
    : (Number.isInteger(status) && status >= 400 && status < 600 ? status : 502);
  const safeMessage = isTimeout
    ? "Tiempo de espera agotado al contactar FacturApi (15s)."
    : isAuthError
    ? "La API key de FacturApi no es válida para este ambiente."
    : "No se pudo validar la conexión con FacturApi.";
  return json({
    ok: false,
    status: httpStatus,
    message: safeMessage,
  }, httpStatus);
}

function resolveOrgNombre(me: FacturapiOrg): string | null {
  return me?.legal?.legal_name ?? me?.legal?.name ?? me?.legal_name ?? me?.name ?? null;
}

function formatOrgResponse(me: FacturapiOrg, ambiente: "sandbox" | "live") {
  return {
    ok: true,
    ambiente,
    facturapi_org_id: me?.id ?? null,
    nombre: resolveOrgNombre(me),
    is_production_ready: typeof me?.is_production_ready === "boolean" ? me.is_production_ready : null,
    pending_steps: Array.isArray(me?.pending_steps) ? me.pending_steps : [],
  };
}

async function runTest(body: Body, sbAdmin: SupabaseClient, json: JsonResponder) {
  const loadedCred = await loadCredentials(sbAdmin, body.organization_id);
  if (!loadedCred.ok) return json({ error: loadedCred.error }, 503);
  const cred = loadedCred.cred;
  if (!cred) return json({ error: "org_facturapi_not_configured", message: "Aún no has cargado credenciales." }, 412);

  const sbForHelper = buildSupabaseLike(sbAdmin, cred, body.ambiente);
  const resolved = await resolveFacturapiKey(sbForHelper, body.organization_id);
  if (!resolved.ok) return json(resolved.data, resolved.data.status);
  console.log("[facturapi-test-conexion] key-resolved");

  try {
    console.log("[facturapi-test-conexion] facturapi-call-start");
    // REF-08: AbortSignal.timeout aborta el fetch de verdad (patrón de
    // _shared/satConsulta.ts y _shared/respaldarXmlTimbrado.ts).
    const me = await fetchFacturapiOrg(
      resolved.data.apiKey,
      AbortSignal.timeout(15_000),
    );
    console.log("[facturapi-test-conexion] facturapi-call-ok", { id: me?.id });
    await persistOrgId(sbAdmin, body.organization_id, me?.id, resolved.data.facturapiOrgId);
    return json(formatOrgResponse(me, body.ambiente), 200);
  } catch (err) {
    return errorResponse(err, json);
  }
}

Deno.serve(wrapEdgeHandler("facturapi-test-conexion", async (req) => {
  // EF-10: endpoints con JWT usan CORS de whitelist (guía _shared/cors.ts).
  const preflight = handlePreflightStrict(req);
  if (preflight) return preflight;
  const json = makeJson(req);
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const body = await parseBody(req);
  if (!body) return json({ error: "invalid_body" }, 400);

  console.log("[facturapi-test-conexion] start", { org: body.organization_id, ambiente: body.ambiente });

  const auth = await authorizeRequest(req, body.organization_id, json);
  if (!auth.ok) return auth.response;
  console.log("[facturapi-test-conexion] auth-ok");

  return await runTest(body, auth.adminClient, json);
}));
