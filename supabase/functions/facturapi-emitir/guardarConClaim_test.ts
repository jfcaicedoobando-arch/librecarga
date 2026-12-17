import { assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { createClient } from "npm:@supabase/supabase-js@2.120.1";
import { guardarConClaim } from "./guardarConClaim.ts";

const cambios = { facturapi_id: "remoto", uuid_fiscal: "ABC", estado: "Emitida" };
const guardado = [{ id: "f" }];
const bloqueo = { code: "55P03", message: "detalle privado" };

async function escenario(...resultados: unknown[]) {
  const operaciones: { url: URL; patch: Record<string, unknown> | null }[] = [];
  const supabase = createClient("http://127.0.0.1:54321", "fake", {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: {
      fetch: (url, init) => {
        const patch = init?.body ? JSON.parse(String(init.body)) : null;
        operaciones.push({ url: new URL(String(url)), patch });
        const r = resultados.shift();
        return Promise.resolve(Response.json(r ?? {}, { status: Array.isArray(r) ? 200 : 400 }));
      },
    },
  });
  const claim = { claimTag: "PENDING:1", claimAt: "now", release: () => Promise.reject(Error("Liberación indebida")) };
  const respuesta = await guardarConClaim({ supabase, facturaId: "f", organizationId: "o", claim }, cambios);
  assertEquals(resultados.length, 0);
  for (const { url, patch } of operaciones) {
    assertEquals(url.pathname, "/rest/v1/facturas");
    assertEquals(url.searchParams.get("id"), "eq.f");
    assertEquals(url.searchParams.get("organization_id"), "eq.o");
    assertEquals(url.searchParams.get("deleted_at"), "is.null");
    if (patch) assertEquals(url.searchParams.get("facturapi_id"), "eq.PENDING:1");
  }
  return { respuesta, operaciones };
}

Deno.test("A3 reintenta solo el CAS local cuando el bloqueo es transitorio", async () => {
  const { respuesta, operaciones } = await escenario(bloqueo, guardado);
  assertEquals(respuesta, null);
  assertEquals(operaciones.map(o => o.patch), [cambios, cambios]);
});

Deno.test("A3 acota los intentos, conserva la referencia recuperable y oculta el detalle SQL", async () => {
  const { respuesta, operaciones } = await escenario(bloqueo, bloqueo, bloqueo, [{ facturapi_id: "PENDING:1" }], []);
  assertEquals(operaciones.length, 5);
  const ultima = operaciones[4];
  assertEquals(ultima.url.searchParams.get("facturapi_pendiente_id"), "is.null");
  assertEquals(ultima.patch?.facturapi_pendiente_id, "remoto");
  assertEquals(ultima.patch?.facturapi_id, undefined);
  assertEquals(respuesta?.status, 500);
  const body = await respuesta?.json();
  assertEquals(body.error, "db_update_failed");
  assertEquals(body.pg_code, "55P03");
  assertEquals(body.reintentable, false);
  assertEquals(body.recuperacion_requerida, true);
  assertStringIncludes(body.message, "Recuperar timbrado");
  assertEquals(JSON.stringify(body).includes("privado"), false);
});

Deno.test("A3 el CAS perdido solo reconoce la misma identidad fiscal", async () => {
  const mismo = await escenario([], [{ ...cambios, uuid_fiscal: "abc" }]);
  assertEquals(mismo.respuesta, null);
  for (const fila of [{ ...cambios, uuid_fiscal: "DEF" }, { ...cambios, facturapi_id: "otro" }]) {
    const { respuesta, operaciones } = await escenario([], [fila]);
    assertEquals(respuesta?.status, 409);
    assertEquals(operaciones.length, 2);
  }
});

Deno.test("A3 una falla permanente no se reintenta ni filtra datos si falla el respaldo", async () => {
  const error = { code: "privado", message: "privado" };
  const { respuesta, operaciones } = await escenario(error, error, error);
  assertEquals(operaciones.length, 3);
  assertEquals(respuesta?.status, 500);
  assertEquals((await respuesta?.text())?.includes("privado"), false);
});
