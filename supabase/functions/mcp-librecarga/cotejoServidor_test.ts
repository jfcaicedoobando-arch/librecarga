import assert from "node:assert/strict";
import { createClient } from "npm:@supabase/supabase-js@2.120.1";
import { conCotejo } from "./cotejoServidor.ts";
import { cuenta, id } from "./handler.fixture.ts";

Deno.test("Cotejo en pausa · una organización histórica exige una única delegación exacta", async () => {
  const env = Deno.env.get;
  const fetch = globalThis.fetch;
  const db = createClient("https://local.invalid", "test", {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const alcance = { acceso: id, org: "00000000-0000-0000-0000-000000000001", company: "empresa" };
  const delegacion = { ...alcance, token: "lp_mcp_" + "a".repeat(64) };
  const interno = { ...alcance, cutoff: "2026-01-01", revision: 1 };
  const consulta = { vista: "eventos", inicio: "2026-12-31", fin: "2026-12-31" };
  const invocar = conCotejo(async () => ({
    data: { interno, consulta, estado: "paused", suspendido: false },
  }), db);
  const leer = () => invocar("local", "lectura", { nombre: "lc_cotejo_contable", filtros: consulta });
  const llamadas: string[] = [];
  let permisos = [delegacion];
  try {
    Deno.env.get = k => k === "LIBREPAQ_URL" ? "http://127.0.0.1:54321/functions/v1/librecarga"
      : k === "LC_MCP_LP_LECTURA" ? JSON.stringify(permisos) : undefined;
    globalThis.fetch = async (url, init) => {
      const { id, params } = await new Request(url, init).json();
      llamadas.push(params.name);
      const structuredContent = params.name === "lp_estado_recepcion" ? { events: [], nextOffset: null }
        : { company: alcance.company, book: { kind: "traditional" }, documents: [] };
      return Response.json({ jsonrpc: "2.0", id, result: { structuredContent } });
    };
    const origen = { consulta, estado: "paused", suspendido: false };
    assert.deepEqual((await leer()).data, { ...origen, destino: [] });
    for (permisos of [[], [delegacion, delegacion], [{ ...delegacion, acceso: cuenta }],
      [{ ...delegacion, org: cuenta }], [{ ...delegacion, company: "otra" }]]) {
      assert.deepEqual((await leer()).data, origen);
    }
    assert.deepEqual(llamadas, ["lp_control_periodo", "lp_estado_recepcion", "lp_control_periodo"]);
  } finally {
    Deno.env.get = env;
    globalThis.fetch = fetch;
  }
});
