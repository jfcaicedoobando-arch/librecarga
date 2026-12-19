/**
 * Corrección P2 · Aislamiento Sandbox/Live en el runtime del webhook.
 *
 * El endpoint acepta UN solo secret: el del ambiente activo de la credencial o
 * el del ambiente declarado en la URL aislada (`&amb=`). Nunca el opuesto.
 */
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { computeSignatureBytes } from "../_shared/facturapi-webhook/helpers.ts";
import { ambienteDeUrl, secretosDeCredencial, validarEvento } from "./secretos.ts";

const u = (qs: string) => new URL(`https://p.supabase.co/functions/v1/facturapi-webhook${qs}`);

Deno.test("ambienteDeUrl: sin &amb manda el ambiente activo; un valor raro es inválido", () => {
  assertEquals(ambienteDeUrl(u("?org=o1")), null);
  assertEquals(ambienteDeUrl(u("?org=o1&amb=")), null);
  assertEquals(ambienteDeUrl(u("?org=o1&amb=sandbox")), "sandbox");
  assertEquals(ambienteDeUrl(u("?org=o1&amb=live")), "live");
  assertEquals(ambienteDeUrl(u("?org=o1&amb=produccion")), "invalido");
});

Deno.test("una firma Sandbox se rechaza cuando la organización está en Live", () => {
  const row = { ambiente: "live", webhook_secret_sandbox: "s-sbx", webhook_secret_live: "s-live" };
  // Sin &amb manda Live: el secret de Sandbox no se prueba nunca.
  const activos = secretosDeCredencial(row, null);
  assertEquals(activos, [{ secret: "s-live", origen: "live" }]);
  assert(!activos.some((s) => s.secret === "s-sbx"));
  // Con la URL aislada de Sandbox sí se usa el de Sandbox, y sólo ése.
  assertEquals(secretosDeCredencial(row, "sandbox"), [{ secret: "s-sbx", origen: "sandbox" }]);
});

Deno.test("una firma Live se rechaza cuando la organización está en Sandbox", () => {
  const row = { ambiente: "sandbox", webhook_secret_sandbox: "s-sbx", webhook_secret_live: "s-live" };
  assertEquals(secretosDeCredencial(row, null), [{ secret: "s-sbx", origen: "sandbox" }]);
});

Deno.test("el ambiente pedido sin su propio secret es fail-closed", () => {
  const row = { ambiente: "live", webhook_secret_sandbox: "s-sbx", webhook_secret: "legado" };
  assertEquals(secretosDeCredencial(row, "live"), []);
});

Deno.test("el secret legado necesita ventana vigente y ningún secret por ambiente", () => {
  const legado = { ambiente: "sandbox", webhook_secret: "legado" };
  Deno.env.delete("FACTURAPI_WEBHOOK_LEGACY_HASTA");
  assertEquals(secretosDeCredencial(legado, null), []);
  Deno.env.set("FACTURAPI_WEBHOOK_LEGACY_HASTA", new Date(Date.now() + 3_600_000).toISOString());
  try {
    assertEquals(secretosDeCredencial(legado, null), [{ secret: "legado", origen: "legacy" }]);
    // Con secret por ambiente, el legado deja de aceptarse aunque haya ventana.
    assertEquals(
      secretosDeCredencial({ ...legado, webhook_secret_sandbox: "s-sbx" }, null),
      [{ secret: "s-sbx", origen: "sandbox" }],
    );
  } finally {
    Deno.env.delete("FACTURAPI_WEBHOOK_LEGACY_HASTA");
  }
});

Deno.test("index.ts valida el &amb antes de resolver secretos y rechaza mismatch de livemode/organization", async () => {
  const src = await Deno.readTextFile(new URL("./index.ts", import.meta.url));
  assert(src.includes("ambienteDeUrl(url)"), "el handler debe leer el ambiente aislado de la URL");
  assert(src.includes("ambiente_invalido"), "un &amb desconocido debe rechazarse");
  assert(
    src.includes("secretosDeCredencial(cred, ambienteUrl)"),
    "la firma debe validarse contra el secret del ambiente resuelto",
  );
  assert(src.includes("ambiente_mismatch"), "un mismatch de event.livemode debe rechazarse con 403");
  assert(src.includes('origenSecret !== "legacy"'), "legacy no debe bloquear por livemode");
  assert(src.includes("event.livemode !== (origenSecret === \"live\")"), "livemode debe coincidir con origenSecret");
  assert(src.includes("organization_mismatch"), "un mismatch de event.organization debe rechazarse con 403");
  assert(src.includes("credRow?.facturapi_org_id"), "debe validar event.organization contra facturapi_org_id");
  assert(src.includes("esUuid(orgId)"), "debe validar formato UUID de ?org=");
  assert(src.includes("credError"), "debe desestructurar error al consultar facturapi_credenciales");
  assert(src.includes('error: "webhook_unavailable", retryable: true'), "error de BD debe responder 503 reintentable");
});

Deno.test("la firma y la estructura se validan antes de publicar un evento", async () => {
  const secret = "local-ficticio";
  const decode = async (value: unknown, bad = false) => {
    const raw = JSON.stringify(value);
    const bytes = new TextEncoder().encode(raw);
    return validarEvento(bytes, raw, bad ? "incorrecta" : await computeSignatureBytes(bytes, secret),
      [{ origen: "sandbox", secret }]);
  };
  for (const value of [null, [], { type: "" }, { type: "invoice", data: [] },
    { type: "receipt", data: { object: { id: 9 } } }]) {
    const result = await decode(value);
    assert(result instanceof Response);
    assertEquals(result.status, 400);
  }
  const event = { type: "invoice.status_updated", id: "evt_1", data: { object: { id: "f1" } } };
  assertEquals(await decode(event), { event, origen: "sandbox" });
  const bad = await decode(null, true);
  assert(bad instanceof Response && bad.status === 401);
});
