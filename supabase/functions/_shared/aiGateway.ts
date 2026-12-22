import type { Logger } from "./logger.ts";

export const AI_GATEWAY_MODEL = "google/gemini-4-hydrogen";
export const AI_GATEWAY_URL = "https://ai.gateway.lovable.dev/v1/chat/completions";

// La reversión es explícita por función. Los dos modelos de PDF y el de
// sugerencias anteriores son alias retirados. Nunca reintentamos con otro modelo.
const rollback = {
  "parse-csf": "google/gemini-3.8-flash",
  "parse-invoice-pdf": "google/gemini-3.8-flash",
  "parse-cfdi-xml": "google/gemini-3.1-flash-lite",
  "auditoria-explicar-hallazgo": "google/gemini-3-flash-preview",
} as const;

type Operation = keyof typeof rollback;
interface GatewayInput {
  apiKey: string;
  payload: Record<string, unknown>;
  timeoutMs: number;
  operation?: Operation;
  log?: Pick<Logger, "info" | "warn">;
}

function selectedModel(operation?: Operation) {
  if (!operation) return AI_GATEWAY_MODEL;
  const key = `LC_AI_${operation.replaceAll("-", "_").toUpperCase()}_MODEL`;
  const selected = Deno.env.get(key) ?? AI_GATEWAY_MODEL;
  if (selected !== AI_GATEWAY_MODEL && selected !== rollback[operation]) {
    throw new Error("Configuración de modelo no válida");
  }
  return selected;
}

function amount(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

type Envelope = {
  error?: unknown;
  model?: unknown;
  usage?: { total_tokens?: unknown; credits?: unknown };
  choices?: {
    message?: { refusal?: unknown; tool_calls?: { function?: { name?: unknown; arguments?: unknown } }[] };
    finish_reason?: string;
  }[];
};

function validEnvelope(json: Envelope | null, payload: GatewayInput["payload"]) {
  if (json?.error || !Array.isArray(json?.choices) || json.choices.length !== 1) return false;
  const choice = json.choices[0];
  if (!choice?.message || choice.message.refusal) return false;
  if (choice.finish_reason !== undefined && !["stop", "tool_calls"].includes(choice.finish_reason)) return false;
  return validTool(choice.message.tool_calls, payload.tool_choice);
}

function validTool(calls: unknown, tool: unknown) {
  const expected = (tool as { function?: { name?: string } })?.function?.name;
  if (!expected) return true;
  return Array.isArray(calls) && calls.length === 1 &&
    calls[0]?.function?.name === expected && typeof calls[0]?.function?.arguments === "string";
}

function review(json: Envelope | null, payload: GatewayInput["payload"], model: string, metrics: Record<string, unknown>) {
  const actual = json?.model;
  if (typeof actual === "string" && /^(google\/)?gemini-[a-z0-9.-]{1,64}$/.test(actual)) {
    metrics.model = actual;
  }
  metrics.total_tokens = amount(json?.usage?.total_tokens);
  metrics.credits = amount(json?.usage?.credits);
  if (actual !== undefined && actual !== model && actual !== model.slice("google/".length)) return "unexpected_model";
  if (!validEnvelope(json, payload)) return "invalid_response";
  return actual === undefined ? "model_unreported" : "ok";
}

async function discardBody(res: Response) {
  await res.body?.cancel().catch(() => {});
  const retryAfter = res.headers.get("Retry-After");
  return new Response(null, { status: res.status, headers: retryAfter ? { "Retry-After": retryAfter } : {} });
}

/** Una solicitud, incluyendo el cuerpo completo. No reenviar errores, credenciales ni documentos al log. */
export async function callAiGateway({ apiKey, payload, timeoutMs, operation, log }: GatewayInput): Promise<Response> {
  const model = selectedModel(operation);
  const start = performance.now();
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  let status = 502;
  let outcome = "network_error";
  const metrics: Record<string, unknown> = { requested_model: model, model: null };
  try {
    const res = await fetch(AI_GATEWAY_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      signal: controller.signal,
      redirect: "error",
      body: JSON.stringify({ ...payload, model }),
    });
    if (!res.ok) {
      outcome = "http_error";
      status = res.status;
      return await discardBody(res);
    }

    // Leer antes de limpiar el temporizador. Un cuerpo cortado puede contener
    // datos del usuario incluso en el mensaje de error de JSON.parse.
    const json = await res.json().catch(() => null);
    controller.signal.throwIfAborted();
    outcome = review(json, payload, model, metrics);
    if (outcome === "unexpected_model" || outcome === "invalid_response") return new Response(null, { status });
    status = 200;
    return Response.json(json);
  } catch (error) {
    if (controller.signal.aborted || (error instanceof Error && ["TimeoutError", "AbortError"].includes(error.name))) {
      outcome = "timeout";
      status = 504;
      throw new DOMException("Tiempo de espera de IA agotado", "AbortError");
    }
    return new Response(null, { status });
  } finally {
    clearTimeout(timeoutId);
    const emit = outcome === "ok" ? log?.info : log?.warn;
    emit?.("ai_gateway_request", {
      status_code: status,
      latency_ms: Math.round(performance.now() - start),
      payload: { event: "ai_gateway_request", outcome, ...metrics },
    });
  }
}
