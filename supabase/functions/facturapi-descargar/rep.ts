import { z } from "npm:zod@4.6.7";
import { buildCors } from "../_shared/cors.ts";
import { descargarRepExacto, type AccesoRep, type PermisoRep } from "../_shared/descargarRep.ts";
import { makeJson } from "../_shared/response.ts";

const exacto = z.strictObject({
  pago_id: z.guid(),
  uuid_rep: z.guid().toUpperCase(),
  tipo: z.enum(["xml", "pdf"]),
});

export async function responderRep(req: Request, body: unknown, acceso: AccesoRep, puedeAcceder: PermisoRep) {
  const json = makeJson(req);
  const entrada = exacto.safeParse(body);
  if (!entrada.success) return json({ error: "rep_invalido" }, 400);
  const { uuid_rep: uuid, tipo } = entrada.data;
  try {
    const archivo = await descargarRepExacto(acceso, puedeAcceder, entrada.data);
    if (archivo === null) return json({ error: "forbidden" }, 403);
    return new Response(archivo, {
      headers: {
        ...buildCors(req),
        "Content-Type": tipo === "pdf" ? "application/pdf" : "application/xml",
        "Content-Disposition": 'attachment; filename="REP_' + uuid + "." + tipo + '"',
        "X-REP-UUID": uuid,
        "Access-Control-Expose-Headers": "Content-Disposition, X-REP-UUID",
        "Cache-Control": "private, max-age=0, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return json({ error: "rep_no_disponible", message: "No se pudo verificar el REP solicitado." }, 409);
  }
}
