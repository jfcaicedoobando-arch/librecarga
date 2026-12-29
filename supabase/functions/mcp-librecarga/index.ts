import { createClient } from "npm:@supabase/supabase-js@2.120.1";
import { wrapEdgeHandler } from "../_shared/sentry.ts";
import { canalFiscal } from "./repServidor.ts";
import { conRep } from "./rep.ts";
import { mcp } from "./handler.ts";
import { loadMcpOAuth } from "./oauth.ts";

const oauth = loadMcpOAuth("lc");

// El acceso fiscal tiene su propia validación. No se reenvía el Bearer ni se crea una sesión de usuario.
Deno.serve(wrapEdgeHandler("mcp-librecarga", async (req) => {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return new Response(null, { status: 503 });
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const descargar = async (ruta: string) => (await db.storage.from("facturas").download(ruta)).data;
  const local = Deno.env.get("LC_MCP_LOCAL_ORIGIN") ?? "";
  if (local && !/^http:\/\/(localhost|lc\.localhost|127\.0\.0\.1)(:\d+)?$/.test(local)) {
    return new Response(null, { status: 503 });
  }
  const base = local || "https://librecarga.com";
  try {
    const path = new URL(req.url).pathname;
    if (oauth?.matches(path)) {
      return await oauth.route(req, async (identity, action, args) => {
        const { data, error } = await db.rpc("mcp_oauth_servicio", {
          p_issuer: identity.issuer,
          p_subject: identity.subject,
          p_client: identity.client,
          p_prepare: identity.prepare,
          p_action: action,
          p_args: args,
        });
        return { data, error: error?.message };
      }, "contexto", (grant, invoke) => mcp(req, conRep((_digest, action, args) => invoke(action, args), descargar), base, {
        ...grant,
        tools: oauth.toolDescriptors,
      }, canalFiscal(db, grant.profileId)));
    }
    if (path.includes("/oauth/")) return new Response(null, { status: 404 });
    return await mcp(req, conRep(async (digest, action, args) => {
      const { data, error } = await db.rpc("mcp_servicio", { p_huella: digest, p_accion: action, p_datos: args });
      return { data, error: error?.message };
    }, descargar), base, undefined, canalFiscal(db));
  } catch {
    return new Response(null, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}));
