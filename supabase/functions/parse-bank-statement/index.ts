import { authenticateOrRespond } from "../_shared/auth.ts";
import { buildCors, handlePreflightStrict } from "../_shared/cors.ts";
import { createLogger } from "../_shared/logger.ts";
import { errorResponse, makeJson } from "../_shared/response.ts";
import { wrapEdgeHandler } from "../_shared/sentry.ts";
import { procesarEstado } from "./procesar.ts";

const fn = "parse-bank-statement";

Deno.serve(wrapEdgeHandler(fn, async (req) => {
  const preflight = handlePreflightStrict(req);
  if (preflight) return preflight;
  const cors = { ...buildCors(req), "Cache-Control": "no-store" };
  if (req.method !== "POST") return errorResponse("Usa POST", 405, cors);
  if (Number(req.headers.get("content-length")) > 1024) return errorResponse("Solicitud muy grande", 413, cors);
  const log = createLogger(req, fn);
  try {
    const auth = await authenticateOrRespond(req, makeJson(req));
    if (auth instanceof Response) return auth;
    const res = await procesarEstado({
      auth, log, cors,
      org: req.headers.get("x-organization-id")?.trim() ?? "",
      body: await req.json().catch(() => null),
      apiKey: Deno.env.get("LOVABLE_API_KEY"),
    });
    log.finish(res.status, res.ok ? "lectura_lista_para_revision" : "lectura_pendiente");
    return res;
  } catch {
    log.finish(503, "lectura_no_disponible");
    return errorResponse("No se pudo leer el estado bancario", 503, cors);
  }
}));
