/**
 * Logger estructurado para edge functions (B.1 / 8.171.0).
 *
 * Escribe en `console.log` (visible en Supabase function logs) y, en
 * paralelo, en la tabla `public.app_logs` para poder consultar desde la UI
 * `/admin/diagnostico`. Falla en silencio si la inserción rompe (no queremos
 * que un fallo de logging derribe el handler).
 *
 * Uso típico:
 *
 *   const log = createLogger(req, 'parse-csf');
 *   const t0 = performance.now();
 *   try {
 *     // ... lógica
 *     log.info('csf parseado', { rfc, latency_ms: performance.now() - t0 });
 *     return jsonResponse(out);
 *   } catch (err) {
 *     log.error('falló parseo', { error: String(err), latency_ms: performance.now() - t0 });
 *     return errorResponse('csf_parse_failed', 500);
 *   }
 */
// deno-lint-ignore-file no-explicit-any
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.119.2";

type Level = "info" | "warn" | "error";

export interface LogContext {
  request_id?: string | null;
  user_id?: string | null;
  organization_id?: string | null;
  status_code?: number | null;
  latency_ms?: number | null;
  payload?: Record<string, unknown> | null;
}

export interface Logger {
  info: (msg: string, ctx?: LogContext) => void;
  warn: (msg: string, ctx?: LogContext) => void;
  error: (msg: string, ctx?: LogContext) => void;
  /** Asigna el user_id verificado (post-authenticate). */
  setUserId: (userId: string | null) => void;
  /** Marca el final del handler con status_code y latencia automática. */
  finish: (status_code: number, msg?: string, ctx?: LogContext) => void;
}

// 12.32.0: ya no decodificamos JWT sin verificar firma. El caller debe pasar
// `userId` ya verificado vía `setUserId()` cuando esté disponible.

let cachedClient: SupabaseClient | null = null;
function getServiceClient() {
  if (cachedClient) return cachedClient;
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_ANON_KEY");
  if (!url || !key) return null;
  cachedClient = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  return cachedClient;
}

async function writeLog(
  level: Level,
  fn: string,
  msg: string,
  baseCtx: LogContext,
  overrideCtx?: LogContext,
): Promise<void> {
  const ctx = { ...baseCtx, ...(overrideCtx ?? {}) };
  // console first — visible en Supabase logs aunque la BD falle
  const line = {
    level,
    fn,
    msg,
    ...ctx,
  };
  if (level === "error") console.error(JSON.stringify(line));
  else if (level === "warn") console.warn(JSON.stringify(line));
  else console.log(JSON.stringify(line));

  const client = getServiceClient();
  if (!client) return;
  try {
    await client.from("app_logs").insert({
      level,
      fn,
      msg,
      request_id: ctx.request_id ?? null,
      user_id: ctx.user_id ?? null,
      organization_id: ctx.organization_id ?? null,
      status_code: ctx.status_code ?? null,
      latency_ms: ctx.latency_ms ?? null,
      payload: ctx.payload ?? null,
    });
  } catch (err) {
    // nunca propagar: el logging no debe romper el handler
    console.error(JSON.stringify({ level: "error", fn: "logger", msg: "writeLog failed", error: String(err) }));
  }
}

/**
 * Crea un logger atado al request actual. El `user_id` queda en `null` hasta
 * que el handler llame `setUserId()` con el sub verificado por `authenticate()`.
 */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createLogger(req: Request, fn: string): Logger {
  const t0 = performance.now();
  const headerReqId =
    req.headers.get("x-request-id") ?? req.headers.get("x-correlation-id");
  const requestId =
    headerReqId && UUID_RE.test(headerReqId) ? headerReqId : crypto.randomUUID();
  const base: LogContext = { request_id: requestId, user_id: null };

  return {
    info: (msg, ctx) => void writeLog("info", fn, msg, base, ctx),
    warn: (msg, ctx) => void writeLog("warn", fn, msg, base, ctx),
    error: (msg, ctx) => void writeLog("error", fn, msg, base, ctx),
    setUserId: (userId) => { base.user_id = userId; },
    finish: (status_code, msg = "request finished", ctx) => {
      const latency_ms = Math.round(performance.now() - t0);
      const level: Level = status_code >= 500 ? "error" : status_code >= 400 ? "warn" : "info";
      void writeLog(level, fn, msg, base, { ...(ctx ?? {}), status_code, latency_ms });
    },
  };
}
