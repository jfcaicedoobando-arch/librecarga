/**
 * Rate limit persistente fail-CLOSED, compartido por endpoints públicos.
 *
 * EC-3: extraído del patrón que ya usaban `demo-access` y `client-error-log`
 * para que cualquier función pública lo consuma sin duplicar la lógica.
 * Si la RPC falla, se corta con 503 (nunca se "abre" el endpoint).
 */
import { createClient } from "npm:@supabase/supabase-js@2.120.1";
import { corsHeaders } from "./cors.ts";
import { jsonResponse } from "./response.ts";
import { postgresTelemetryCode } from "./scrubTelemetryData.ts";
import { captureEdgeException } from "./sentry.ts";

/** IP del solicitante (best-effort: XFF es falsificable, de ahí el tope global). */
export function ipDeRequest(req: Request): string {
  const xff = req.headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0].trim();
  return req.headers.get("cf-connecting-ip") || req.headers.get("x-real-ip") || "unknown";
}

interface ReglaRateLimit {
  key: string;
  windowSeconds: number;
  max: number;
  retryAfterFallback?: number;
}

export interface ClienteCuotas {
  rpc(
    fn: "check_ratelimit",
    args: { p_key: string; p_window_seconds: number; p_max: number },
  ): PromiseLike<{ data: unknown; error: { message: string } | null }>;
}

// 0204 reserva check_ratelimit al servidor. Nunca heredar Authorization del solicitante.
export function crearClienteCuotas(): ClienteCuotas | null {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return null;
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

export async function consultarCuota(client: ClienteCuotas | null, regla: ReglaRateLimit) {
  if (!client) return { error: "not_configured" } as const;
  try {
    const { data, error } = await client.rpc("check_ratelimit", {
      p_key: regla.key, p_window_seconds: regla.windowSeconds, p_max: regla.max,
    });
    if (error) {
      const html = /^\s*<(!doctype|html)/i.test(error.message);
      return { error: html ? "gateway_html" : postgresTelemetryCode(error) ?? "rpc_error" } as const;
    }
    if (!data || typeof data !== "object" || !("ok" in data) || typeof data.ok !== "boolean") {
      return { error: "invalid_response" } as const;
    }
    const retry = "retry_after" in data ? data.retry_after : undefined;
    return { ok: data.ok, retryAfter: typeof retry === "number" ? retry : undefined } as const;
  } catch {
    return { error: "rpc_unavailable" } as const;
  }
}

async function aplicarRegla(
  client: ClienteCuotas | null,
  fn: string,
  regla: ReglaRateLimit,
): Promise<Response | null> {
  const { error, ok, retryAfter } = await consultarCuota(client, regla);
  if (error) {
    await captureEdgeException(new Error(`check_ratelimit failed: ${error}`), {
      fn,
      status_code: 503,
    });
    return jsonResponse({ error: "rate_limit_unavailable", code: "rate_limit_unavailable" }, 503, {
      ...corsHeaders,
      "Retry-After": "30",
    });
  }
  if (!ok) {
    return jsonResponse({ error: "rate_limited", code: "rate_limited" }, 429, {
      ...corsHeaders,
      "Retry-After": String(retryAfter ?? regla.retryAfterFallback ?? 60),
    });
  }
  return null;
}

/**
 * Aplica por-IP y luego el tope global. Devuelve una `Response` cuando hay que
 * cortar, o `null` si se puede continuar.
 */
export async function limitarPeticionesPublicas(
  client: ClienteCuotas | null,
  req: Request,
  opts: {
    fn: string;
    porIp: { windowSeconds: number; max: number };
    global: { windowSeconds: number; max: number };
  },
): Promise<Response | null> {
  const porIp = await aplicarRegla(client, opts.fn, {
    key: `${opts.fn}:${ipDeRequest(req)}`,
    windowSeconds: opts.porIp.windowSeconds,
    max: opts.porIp.max,
  });
  if (porIp) return porIp;

  return await aplicarRegla(client, opts.fn, {
    key: `${opts.fn}:global`,
    windowSeconds: opts.global.windowSeconds,
    max: opts.global.max,
    retryAfterFallback: 300,
  });
}
