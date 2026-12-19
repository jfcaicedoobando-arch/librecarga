/**
 * AUDIT-17.1 — Notifica por email a operadores/admins de la organización
 * cuando un cliente responde una cotización desde el portal.
 */
import { createClient } from "npm:@supabase/supabase-js@2.120.1";
import { buildCors, handlePreflightStrict } from "../_shared/cors.ts";
import { authenticate, type AuthContext } from "../_shared/auth.ts";
import { wrapEdgeHandler, captureEdgeException } from "../_shared/sentry.ts";
import {
  badRequest,
  jsonResponse,
  parseInput,
  sendToRecipients,
} from "./helpers.ts";


async function readBody(req: Request): Promise<unknown | null> {
  try {
    return await req.json();
  } catch {
    return null;
  }
}

async function authOrError(req: Request) {
  const cors = buildCors(req);
  try {
    return { ctx: await authenticate(req) };
  } catch (e) {
    const msg = (e as Error).message ?? "";
    const status = msg.startsWith("401:") ? 401 : msg.startsWith("503:") ? 503 : 500;
    return { error: badRequest(msg.replace(/^\d+:/, ""), status, cors) };
  }
}

/** R3 · P3 — dedupe por (cotización, estado) + tope por usuario portal. */
async function checkThrottle(
  ctx: AuthContext,
  cotizacionId: string,
  estado: string,
  cors: Record<string, string>,
): Promise<Response | null> {
  const reglas = [
    { key: `cotizacion-respuesta:${cotizacionId}:${estado}`, windowSeconds: 600, max: 1, duplicada: true },
    { key: `cotizacion-respuesta:user:${ctx.userId}`, windowSeconds: 3600, max: 30, duplicada: false },
  ];
  for (const regla of reglas) {
    const { data, error } = await ctx.adminClient.rpc("check_ratelimit", {
      p_key: regla.key,
      p_window_seconds: regla.windowSeconds,
      p_max: regla.max,
    });
    if (error) {
      await captureEdgeException(new Error(`check_ratelimit failed: ${error.message}`), {
        fn: "notificar-respuesta-cotizacion",
      });
      continue; // fail-open: la notificación legítima no se pierde
    }
    const res = data as { ok?: boolean } | null;
    if (res?.ok === false) {
      return regla.duplicada
        // Misma respuesta ya notificada hace <10 min: idempotente, no es error.
        ? jsonResponse({ sent: 0, deduplicated: true }, 200, cors)
        : jsonResponse({ error: "Demasiadas notificaciones; intenta más tarde" }, 429, cors);
    }
  }
  return null;
}

Deno.serve(
  wrapEdgeHandler("notificar-respuesta-cotizacion", async (req) => {
    const preflight = handlePreflightStrict(req);
    if (preflight) return preflight;
    const cors = buildCors(req);
    if (req.method !== "POST") return badRequest("Método no permitido", 405, cors);

    const auth = await authOrError(req);
    if (auth.error) return auth.error;
    const ctx = auth.ctx!;

    const raw = await readBody(req);
    if (raw === null) return badRequest("JSON inválido", 400, cors);

    const parsed = parseInput(raw);
    if ("error" in parsed) return badRequest(parsed.error, 400, cors);

    const { data: operadores, error: rpcErr } = await ctx.anonClient.rpc(
      "get_operadores_para_cotizacion",
      { p_cotizacion_id: parsed.cotizacionId },
    );
    if (rpcErr) {
      console.error("get_operadores_para_cotizacion failed", rpcErr);
      return badRequest("No se pudieron resolver destinatarios", 500, cors);
    }

    const recipients = operadores ?? [];
    if (recipients.length === 0) return jsonResponse({ sent: 0 }, 200, cors);

    // R3 · P3: freno de frecuencia DESPUÉS de autorizar acceso a la cotización.
    const throttle = await checkThrottle(ctx, parsed.cotizacionId, parsed.estado, cors);
    if (throttle) return throttle;

    const { data: cot, error: cotErr } = await ctx.adminClient
      .from("cotizaciones")
      .select("folio,cliente_nombre,organization_id")
      .eq("id", parsed.cotizacionId)
      .is("deleted_at", null)
      .maybeSingle();
    if (cotErr || !cot) {
      console.error("cotizacion fetch failed", cotErr);
      return badRequest("Cotización no encontrada", 404, cors);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const invoker = createClient(supabaseUrl, serviceKey);
    const baseUrl = Deno.env.get("PUBLIC_SITE_URL") ?? "https://librecarga.com";
    const enlace = `${baseUrl.replace(/\/+$/, "")}/cotizaciones/${parsed.cotizacionId}`;

    const result = await sendToRecipients({
      invoker,
      recipients,
      cotizacionId: parsed.cotizacionId,
      estado: parsed.estado,
      comentario: parsed.comentario,
      folio: cot.folio ?? "",
      cliente: cot.cliente_nombre ?? "",
      enlace,
    });

    return jsonResponse(result, 200, cors);
  }),
);
