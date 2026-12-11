/** Caso de uso REAL: sólo I/O externo es doble; jamás copiar la orquestación. */
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { emitirRepCasoUso, type ArgsCasoUsoRep } from "./casoUso.ts";
import { fixtureRep } from "./fixturesOrquestacion_test_support.ts";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

async function execute(options: Parameters<typeof fixtureRep>[0] = {}, forzar?: "sandbox" | "live" | "sin_llave") {
  const fixture = fixtureRep(options);
  const perfiles: unknown[] = [];
  const ambientes: string[] = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = () => {
    fixture.events.push("xml");
    return Promise.resolve(new Response("<xml/>", { status: 200 }));
  };
  try {
    const response = await emitirRepCasoUso({
      supabase: fixture.supabase as unknown as ArgsCasoUsoRep["supabase"],
      admin: fixture.supabase as unknown as ArgsCasoUsoRep["admin"],
      pagoId: "pago-1", usuario: { id: "usuario-1" }, json,
      resolverFacturapi: async (org, origen, ambiente) => {
        assertEquals(org, "org-1");
        perfiles.push(origen);
        ambientes.push(ambiente);
        if (forzar === "sin_llave") return { ok: false, response: json({ error: "org_facturapi_not_configured" }, 412) };
        return { ok: true, data: { client: fixture.client, apiKey: "sk_test_mock", ambiente: forzar ?? ambiente } };
      },
    });
    return { ...fixture, perfiles, ambientes, response, body: await response.json() };
  } finally { globalThis.fetch = originalFetch; }
}

for (const summary of ["divergent", "unavailable"] as const) {
  Deno.test(`orquestación REP: resumen ${summary} impide claim Y emisión`, async () => {
    const r = await execute({ summary });
    assertEquals(r.response.status, summary === "divergent" ? 422 : 503);
    assertEquals(r.events, ["summary"]);
    assertEquals(r.payloads.length, 0);
    assertEquals(r.patches.length, 0);
  });
}

Deno.test("orquestación REP: claim ocupado corta antes de create", async () => {
  const r = await execute({ claimTaken: true });
  assertEquals(r.response.status, 409);
  assertEquals(r.events, ["summary", "claim"]);
  assertEquals(r.payloads.length, 0);
});

Deno.test("orquestación REP: pending conserva correlación, sin XML ni Timbrado", async () => {
  const r = await execute({ pending: true });
  assertEquals(r.response.status, 202);
  assertEquals(r.events, ["summary", "claim", "create", "pending"]);
  assertEquals(r.payloads.length, 1);
  assert(String(r.payloads[0].idempotency_key).startsWith("PENDING:"));
  assertEquals(r.payloads[0].idempotency_key, r.payloads[0].external_id);
  assertEquals(r.pago.facturapi_rep_id, r.payloads[0].idempotency_key);
  assertEquals(r.pago.facturapi_rep_pendiente_id, "rep-remoto-1");
  assertEquals(r.patches.some(p => p.estado_rep === "Timbrado" || p.uuid_rep), false);
});

Deno.test("orquestación REP: éxito valida→claim→create→respaldo→persistencia", async () => {
  const r = await execute();
  assertEquals(r.response.status, 200);
  assertEquals(r.events, ["summary", "claim", "create", "xml", "persist"]);
  assertEquals(r.payloads.length, 1);
  assertEquals(r.body.uuid, "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee");
  assertEquals(r.pago.estado_rep, "Timbrado");
  assertEquals(r.pago.facturapi_rep_id, "rep-remoto-1");
});

Deno.test("orquestación REP: usa ambiente y receptor congelados en el CFDI", async () => {
  const receptor = { id: "cliente-1", nombre: "Receptor del CFDI original",
    rfc: "EKU9003173C9", regimen_fiscal: "601", codigo_postal: "01010" };
  const r = await execute({ factura: {
    evaluacion_fiscal: {}, ambiente: "sandbox",
    snapshot_emision: { evaluacion_fiscal: {}, cliente_snapshot: receptor,
      organizacion_snapshot: { id: "org-1", facturapi_org_id: "pac-qa", rfc: "GODE561231GR8",
        regimen_fiscal: "626", codigo_postal: "01000" } },
  } });
  assertEquals(r.response.status, 202);
  assertEquals(r.events, ["summary", "reservar_rep_isr", "create", "xml", "registrar_resultado_rep_isr"]);
  assertEquals(r.perfiles, [{ ambiente: "sandbox", receptor,
    emisor: { facturapiOrgId: "pac-qa", rfc: "GODE561231GR8", regimen: "626", cp: "01000" } }]);
  assertEquals(r.payloads[0].customer, {
    legal_name: receptor.nombre, tax_id: receptor.rfc, tax_system: "601", address: { zip: "01010" },
  });
});

Deno.test("orquestación REP: falla al persistir no libera claim ni vuelve a emitir", async () => {
  const r = await execute({ persistenceFails: true });
  assertEquals(r.response.status, 500);
  assertEquals(r.body.error, "db_update_failed");
  assertEquals(r.payloads.length, 1);
  assertEquals(r.pago.facturapi_rep_id, r.payloads[0].idempotency_key);
  assertEquals(r.pago.uuid_rep, null);
  assertEquals(r.patches.some(p => p.facturapi_rep_id === null), false);
});

for (const factura of [{ deleted_at: "2026-10-01T00:00:00Z" }, { organization_id: "org-ajena" }]) {
  Deno.test(`orquestación REP: padre no vigente/ajeno ${JSON.stringify(factura)} corta antes del proveedor`, async () => {
    const r = await execute({ factura });
    assertEquals(r.response.status, 404);
    assertEquals(r.body.error, "factura_not_found");
    assertEquals(r.events, []);
    assertEquals(r.payloads, []);
    assertEquals(r.patches, []);
  });
}

for (const ambiente of ["sandbox", "live"]) {
  Deno.test(`F116-010 REP histórico conserva el ambiente ${ambiente} sin inventar un perfil`, async () => {
    const r = await execute({ factura: { ambiente, evaluacion_fiscal: null } });
    assertEquals(r.ambientes, [ambiente]);
    assertEquals(r.perfiles, [null]);
    assertEquals(r.response.status, 200);
    assertEquals(r.payloads.length, 1);
  });
}

Deno.test("F116-010 REP sin ambiente, sin credencial o con SDK de otro entorno no prepara ni emite", async () => {
  for (const [ambiente, forzar, estado] of [[null, undefined, 409], ["otro", undefined, 409],
    ["live", "sandbox", 409], ["sandbox", "sin_llave", 412]] as const) {
    const r = await execute({ factura: { ambiente, evaluacion_fiscal: null } }, forzar);
    assertEquals(r.response.status, estado);
    assertEquals(r.ambientes, forzar ? [ambiente] : []);
    assertEquals(r.events, []);
    assertEquals(r.payloads, []);
    assertEquals(r.patches, []);
  }
});
