import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.120.1";
import { buildCors } from "../_shared/cors.ts";
import { originales, solicitudAg19 } from "./ag19.ts";

// El permiso y la organización proceden exclusivamente de la sesión del navegador.
// Esta ruta sólo prepara. El usuario decide a través de ag19_erp.
export async function prepararWeb(req: Request, url: string, db: SupabaseClient) {
  const headers = { ...buildCors(req), "Cache-Control": "no-store" };
  if (req.method === "OPTIONS") return new Response(null, { headers });
  const fail = (error: string) => Response.json({ error }, { headers });
  const key = Deno.env.get("SUPABASE_ANON_KEY");
  const Authorization = req.headers.get("authorization");
  if (!key || !Authorization || req.method !== "POST") return fail("AG19_PERMISO");
  if (Number(req.headers.get("content-length")) > 8192) return fail("AG19_DATOS");
  try {
    const entrada = solicitudAg19.safeParse(await req.json());
    if (!entrada.success) return fail("AG19_DATOS");
    const datos = entrada.data;
    const scope = req.headers.get("x-organization-id");
    if (!scope) return fail("AG19_PERMISO");
    const session = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization, "x-organization-id": scope } },
    });
    const ctx = await session.rpc("ag19_erp", { p_accion: "fuentes", p_datos: datos });
    if (ctx.error) return fail(ctx.error.message === "AG19_XML" ? "AG19_XML" : "AG19_PERMISO");
    if (ctx.data?.org !== scope) return fail("AG19_PERMISO");
    const { org, actor, xmls } = await originales(ctx.data, datos.cliente, async (path) =>
      (await session.storage.from("documentos").download(path)).data);
    const res = await db.rpc("ag19_preparar_web", { p_org: org, p_actor: actor, p_datos: datos, p_xmls: xmls });
    if (res.error) {
      const code = res.error.message;
      return fail(/^AG19_[A-Z]+$/.test(code) ? code : code.startsWith("CXCE_") ? "AG19_XML" : "AG19_REVISAR");
    }
    return Response.json(res.data, { headers });
  } catch {
    return fail("AG19_XML");
  }
}
