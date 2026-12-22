import { createClient } from "npm:@supabase/supabase-js@2.120.1";
import { wrapEdgeHandler } from "../_shared/sentry.ts";
import { mcp } from "./handler.ts";

// Una sola RPC de servicio. No se reenvía el Bearer ni se crea una sesión de usuario.
Deno.serve(wrapEdgeHandler("mcp-librecarga", async (req) => {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return new Response(null, { status: 503 });
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const local = Deno.env.get("LC_MCP_LOCAL_ORIGIN") ?? "";
  const base = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(local) ? local : "https://librecarga.com";
  try {
    return await mcp(req, async (digest, action, args) => {
      const { data, error } = await db.rpc("mcp_servicio", { p_huella: digest, p_accion: action, p_datos: args });
      return { data, error: error?.message };
    }, base);
  } catch {
    return new Response(null, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}));
