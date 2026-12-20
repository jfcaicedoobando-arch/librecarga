/** Public Sentry transport: validate the destination and forward exact bytes. */
import { ALLOWED_PROJECT_IDS, excedeContentLength, leerEnvelopeAcotado, readEnvelopeDestination } from "./envelope.ts";

const ALLOWED_HOSTS = new Set(["o4511415732404224.ingest.us.sentry.io"]);
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-sentry-auth",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Expose-Headers": "Retry-After, X-Sentry-Rate-Limits",
};
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = 180;
const RATE_LIMIT_GLOBAL_MAX = 2000;
const RATE_BUCKETS_MAX = 5000;
const rateBuckets = new Map<string, number[]>();
let globalBucket: number[] = [];

function getClientIp(req: Request): string {
  return req.headers.get("cf-connecting-ip") ?? req.headers.get("x-real-ip")
    ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
}

export function checkRateLimit(ip: string, now = Date.now()): boolean {
  const cutoff = now - RATE_LIMIT_WINDOW_MS;
  globalBucket = globalBucket.filter((time) => time > cutoff);
  if (globalBucket.length >= RATE_LIMIT_GLOBAL_MAX) return false;
  const existing = rateBuckets.get(ip);
  const bucket = (existing ?? []).filter((time) => time > cutoff);
  if (bucket.length >= RATE_LIMIT_MAX) return false;
  bucket.push(now);
  globalBucket.push(now);
  if (existing !== undefined) {
    // Re-insert so Map iteration order tracks recency (FIFO eviction).
    rateBuckets.delete(ip);
  } else if (rateBuckets.size >= RATE_BUCKETS_MAX) {
    for (const [key, values] of rateBuckets) {
      if (values.length === 0 || values[values.length - 1] <= cutoff) {
        rateBuckets.delete(key);
      }
    }
    while (rateBuckets.size >= RATE_BUCKETS_MAX) {
      const oldestKey = rateBuckets.keys().next().value;
      if (oldestKey === undefined) break;
      rateBuckets.delete(oldestKey);
    }
  }
  rateBuckets.set(ip, bucket);
  return true;
}

export async function handleEnvelopeRequest(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return new Response("method_not_allowed", { status: 405, headers: corsHeaders });
  const startedAt = performance.now();
  const finish = (response: Response, outcome: string) => {
    // Supabase logs can count outcomes even if the Sentry transport is unavailable.
    console.info(JSON.stringify({
      fn: "sentry-tunnel", outcome, status: response.status,
      latency_ms: Math.round(performance.now() - startedAt),
    }));
    return response;
  };
  if (excedeContentLength(req)) {
    return finish(new Response("payload_too_large", { status: 413, headers: corsHeaders }), "payload_too_large");
  }
  if (!checkRateLimit(getClientIp(req))) {
    return finish(new Response("rate_limited", { status: 429, headers: { ...corsHeaders, "Retry-After": "60" } }), "rate_limited");
  }
  try {
    const bytes = await leerEnvelopeAcotado(req);
    if (bytes === null) {
      return finish(new Response("payload_too_large", { status: 413, headers: corsHeaders }), "payload_too_large");
    }
    const destination = readEnvelopeDestination(bytes);
    if (!destination) {
      return finish(new Response("invalid_envelope", { status: 400, headers: corsHeaders }), "invalid_envelope");
    }
    if (!ALLOWED_HOSTS.has(destination.host) || !ALLOWED_PROJECT_IDS.has(destination.projectId)) {
      return finish(new Response("host_not_allowed", { status: 403, headers: corsHeaders }), "host_not_allowed");
    }
    const res = await fetch(`https://${destination.host}/api/${destination.projectId}/envelope/`, {
      method: "POST",
      headers: { "Content-Type": "application/x-sentry-envelope" },
      body: bytes.buffer as ArrayBuffer,
      signal: AbortSignal.timeout(5000),
    });
    const headers = new Headers({ ...corsHeaders, "Content-Type": res.headers.get("Content-Type") ?? "application/json" });
    for (const name of ["Retry-After", "X-Sentry-Rate-Limits"]) {
      const value = res.headers.get(name);
      if (value) headers.set(name, value);
    }
    return finish(new Response(res.body, { status: res.status, headers }), res.ok ? "forwarded" : "upstream_rejected");
  } catch {
    // Never log the envelope or an upstream URL containing the DSN key.
    return finish(new Response(JSON.stringify({ error: "tunnel_failed" }), {
      status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" },
    }), "tunnel_failed");
  }
}
