import { authenticateOrRespond } from "../_shared/auth.ts";
import { handlePreflightStrict } from "../_shared/cors.ts";
import { makeJson } from "../_shared/response.ts";
import { wrapEdgeHandler } from "../_shared/sentry.ts";
import { esUuid } from "../_shared/uuid.ts";
import { ejecutarAgrupado, ErrorAgrupado } from "../_shared/repAgrupado/motor.ts";
import { leerSolicitud } from "../_shared/repAgrupado/contrato.ts";

async function cuerpo(req: Request) {
  const reader = req.body?.getReader();
  if (!reader) throw new ErrorAgrupado("DATOS");
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let texto = "", bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 2 * 1048576) {
        await reader.cancel();
        throw new ErrorAgrupado("DATOS");
      }
      texto += decoder.decode(value, { stream: true });
    }
    return leerSolicitud(JSON.parse(texto + decoder.decode()));
  } catch { throw new ErrorAgrupado("DATOS"); }
  finally { reader.releaseLock(); }
}

Deno.serve(wrapEdgeHandler("rep-agrupado", async req => {
  const cors = handlePreflightStrict(req);
  if (cors) return cors;
  const json = makeJson(req);
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const auth = await authenticateOrRespond(req, json);
  if (auth instanceof Response) return auth;
  try {
    const org = req.headers.get("x-organization-id");
    if (!esUuid(org)) throw new ErrorAgrupado("PERMISO");
    const s = await cuerpo(req);
    // La lectura con el JWT del usuario aplica el alcance de la organización activa antes de elevar el RPC.
    const { data, error } = await auth.anonClient.from("bbva_movimientos").select("id")
      .eq("organization_id", org).eq("id", s.movimiento).is("deleted_at", null).single();
    if (error || !data) throw new ErrorAgrupado("PERMISO");
    return json(await ejecutarAgrupado(auth.adminClient, { actor: auth.userId, org, acceso: null }, s));
  } catch (e) {
    const fallo = e instanceof ErrorAgrupado ? e : new ErrorAgrupado("PENDIENTE");
    return json({ error: fallo.codigo, message: fallo.message },
      fallo.codigo === "PERMISO" ? 403 : fallo.codigo === "DATOS" ? 400 : 409);
  }
}));
