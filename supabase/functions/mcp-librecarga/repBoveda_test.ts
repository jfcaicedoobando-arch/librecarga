import assert from "node:assert/strict";
import { createClient } from "npm:@supabase/supabase-js@2.120.1";
import { archivosRep } from "./repBoveda.ts";

const org = "00000000-0000-0000-0000-000000000001";
const rfc = "AAA010101AAA";
const cuerpo = { org, referencia: crypto.randomUUID(), documentos: [{ uuid: crypto.randomUUID(), xml: "<solo-prueba/>" }] };
const destino = "https://bridge.example.test/functions/v1/librecarga";

Deno.test("Bóveda · envío a la ruta documental fija aun en pausa, ningún evento o reactivación", async () => {
  const env = Deno.env.get;
  const fetch = globalThis.fetch;
  const envios: Request[] = [];
  let cambio = {};
  const db = createClient("https://local.invalid", "test", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: (url, init) => {
      const req = new Request(url, init);
      const { pathname, searchParams } = new URL(req.url);
      assert.equal(req.method, "GET");
      if (pathname.endsWith("/cuentas_bancarias")) {
        assert.equal(searchParams.get("activa"), "eq.true");
        return Promise.resolve(Response.json({ organization_id: org }));
      }
      if (pathname.endsWith("/configuracion")) return Promise.resolve(Response.json([{ valor: rfc }]));
      assert(pathname.endsWith("/lp_connections"));
      assert.equal(searchParams.get("org"), "eq." + org);
      return Promise.resolve(Response.json({ org, rfc, company: "destino", credential: "local-test",
        conciliacion_2027: true, state: "paused", suspended: false, remote_suspended: false, ...cambio }));
    } },
  });
  try {
    Deno.env.get = k => k === "LIBREPAQ_URL" ? destino : undefined;
    globalThis.fetch = (url, init) => {
      envios.push(new Request(url, init));
      return Promise.resolve(Response.json({ resultados: [] }));
    };
    const canal = archivosRep(db);
    assert.equal(await canal.organizacion(crypto.randomUUID()), org);
    for (cambio of [{ state: "revoked" }, { company: null }, { suspended: true }, { remote_suspended: true },
      { conciliacion_2027: false }, { rfc: "BBB010101BBB" }]) {
      await assert.rejects(() => canal.enviar(cuerpo));
    }
    cambio = {};
    await canal.enviar(cuerpo);
    assert.equal(envios.length, 1);
    assert.equal(envios[0].method, "POST");
    assert.equal(envios[0].url, destino + "/v1/rep-xml");
    assert.equal(envios[0].redirect, "error");
    assert.equal(envios[0].headers.get("authorization"), "Bearer local-test");
    assert.deepEqual(await envios[0].json(), cuerpo);
  } finally {
    Deno.env.get = env;
    globalThis.fetch = fetch;
  }
});
