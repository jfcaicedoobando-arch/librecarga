/**
 * client-error-log — recibe errores del frontend (ErrorBoundary) y los persiste
 * en `app_logs` con fn='client' mediante la RPC `log_client_error_v1`.
 *
 * El registro conserva ANON_KEY y el JWT opcional para que la RPC atribuya
 * `auth.uid()`. Sólo el control de cuotas por IP y global usa el rol de servicio.
 */
import { createClient } from "npm:@supabase/supabase-js@2.120.1";
import { corsHeaders, handlePreflight } from "../_shared/cors.ts";
import { type ClienteCuotas, consultarCuota, crearClienteCuotas } from "../_shared/ratelimit.ts";
import { wrapEdgeHandler, captureEdgeException } from "../_shared/sentry.ts";
import { esClientErrorPayload, type ClientErrorPayload } from "./payload.ts";

/**
 * N51 (Ola 4): límite de tamaño del body. El payload real son 6 strings
 * truncados a ≤8 KB; 64 KB sobra y evita cargar bodies enormes en memoria
 * (antes el truncado ocurría DESPUÉS de parsear todo el body).
 */
export const MAX_BODY_BYTES = 64 * 1024;

type RpcClient = {
  rpc: (
    fn: "log_client_error_v1",
    args: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: { message?: string } | null }>;
};

export function getClientIp(req: Request): string {
  const cf = req.headers.get("cf-connecting-ip")?.trim();
  if (cf) return cf;
  const realIp = req.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  const xff = req.headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0].trim() || "unknown";
  return "unknown";
}

export function truncate(value: unknown, max: number): string | null {
  if (value == null) return null;
  const s = typeof value === "string" ? value : JSON.stringify(value);
  return s.length > max ? s.slice(0, max) : s;
}

/**
 * R2 seguridad: llave de rate-limit por IP confiable (cf-connecting-ip /
 * x-real-ip). No concatena `x-client-info` arbitrario del cliente porque
 * permitía evadir el límite rotando ese header.
 */
export function buildRateLimitKey(req: Request): string {
  return `client-error-log:${getClientIp(req)}`;
}

function jsonResponse(body: unknown, status: number, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json", ...extraHeaders },
  });
}

async function readBodyCapped(req: Request, maxBytes: number): Promise<string | null> {
  if (!req.body) {
    const raw = await req.text();
    return raw.length > maxBytes ? null : raw;
  }
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }
  return new TextDecoder().decode(merged);
}

/**
 * N51 (Ola 4): lógica principal extraída para poder testearla con un cliente
 * RPC simulado (sin levantar `createClient` real ni la red).
 */
export async function handleClientErrorLog(
  req: Request,
  client: RpcClient,
  requestId: string,
  cuotas: ClienteCuotas | null,
): Promise<Response> {
  // N51 (Ola 4): rechazar bodies enormes ANTES de leer el stream.
  const contentLength = Number(req.headers.get("content-length") ?? "0");
  if (contentLength > MAX_BODY_BYTES) {
    return jsonResponse({ error: "payload_too_large" }, 413);
  }

  for (const [key, max] of [[buildRateLimitKey(req), 20], ["client-error-log:global", 200]] as const) {
    const { ok, retryAfter, error: rlError } = await consultarCuota(cuotas, { key, windowSeconds: 60, max });
    // N51 (Ola 4): fail-CLOSED — antes un error de la RPC dejaba pasar la
    // petición (rate limit decorativo justo cuando la BD está en problemas).
    if (rlError) {
      console.error("client-error-log ratelimit rpc failed:", rlError);
      // JAVASCRIPT-REACT-54: cuando la BD/gateway responde 5xx con una página
      // HTML (Cloudflare 502/522/523), es indisponibilidad transitoria de
      // infraestructura, no un bug: se registra en consola pero no se envía a
      // Sentry para no ahogar el proyecto con HTML sin valor de diagnóstico.
      if (rlError !== "gateway_html") {
        await captureEdgeException(new Error(`check_ratelimit failed: ${rlError}`), {
          fn: "client-error-log",
          status_code: 503,
          request_id: requestId,
        });
      }
      return jsonResponse({ error: "rate_limit_unavailable" }, 503, { "Retry-After": "30" });
    }

    if (!ok) {
      return jsonResponse(
        { error: "rate_limited" },
        429,
        { "Retry-After": String(retryAfter ?? 60) },
      );
    }
  }

  let body: ClientErrorPayload;
  try {
    // N51 (Ola 4): red de seguridad para requests chunked sin Content-Length:
    // lee el stream acotando bytes en vuelo para no cargar payloads enormes en RAM.
    const raw = await readBodyCapped(req, MAX_BODY_BYTES);
    if (raw === null) {
      return jsonResponse({ error: "payload_too_large" }, 413);
    }
    const parsed: unknown = JSON.parse(raw);
    // JAVASCRIPT-REACT-79: JSON válido pero no-objeto (`null`, número, arreglo)
    // reventaba al leer `body.message`; es input inválido, no un fallo interno.
    if (!esClientErrorPayload(parsed)) {
      return jsonResponse({ error: "invalid_payload" }, 400);
    }
    body = parsed;
  } catch {
    return jsonResponse({ error: "invalid_json" }, 400);
  }

  const { error } = await client.rpc("log_client_error_v1", {
    p_message: truncate(body.message, 1000) ?? "(sin mensaje)",
    p_stack: truncate(body.stack, 8000),
    p_component_stack: truncate(body.component_stack, 4000),
    p_route: truncate(body.route, 500),
    p_user_agent: truncate(body.user_agent, 500),
    p_app_version: truncate(body.app_version, 50),
    p_request_id: requestId,
  });

  if (error) {
    console.error("client-error-log rpc failed:", error.message);
    await captureEdgeException(new Error(`log_client_error_v1 failed: ${error.message}`), {
      fn: "client-error-log",
      status_code: 500,
      request_id: requestId,
    });
    return jsonResponse({ error: "insert_failed" }, 500);
  }

  return jsonResponse({ ok: true, request_id: requestId }, 200);
}

Deno.serve(wrapEdgeHandler("client-error-log", async (req: Request) => {
  // 13.114.19: try/catch externo para que errores en `createClient`,
  // `check_ratelimit` RPC o cualquier excepción imprevista lleguen a Sentry
  // (antes sólo se reportaba el fallo de `log_client_error_v1`).
  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const headerReqId =
    req.headers.get("x-request-id") ?? req.headers.get("x-correlation-id");
  const requestId =
    headerReqId && UUID_RE.test(headerReqId) ? headerReqId : crypto.randomUUID();

  try {
    const preflight = handlePreflight(req);
    if (preflight) return preflight;
    if (req.method !== "POST") {
      return jsonResponse({ error: "method_not_allowed" }, 405);
    }

    const url = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    if (!url || !anonKey) {
      return jsonResponse({ error: "config_missing" }, 500);
    }

    const authHeader = req.headers.get("Authorization");
    const client = createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: authHeader ? { headers: { Authorization: authHeader } } : {},
    });

    return await handleClientErrorLog(req, client, requestId, crearClienteCuotas());
  } catch (err) {
    console.error("client-error-log unhandled:", err);
    await captureEdgeException(err, {
      fn: "client-error-log",
      status_code: 500,
      request_id: requestId,
      extra: { phase: "handler_root" },
    });
    return jsonResponse({ error: "internal_error" }, 500);
  }
}));
