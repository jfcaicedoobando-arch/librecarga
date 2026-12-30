import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { usoCfdiDesdeXml, resolverUsoCfdiEfectivo } from "../_shared/usoCfdiEfectivo.ts";
import { respaldarXmlTimbrado } from "../_shared/respaldarXmlTimbrado.ts";
import { parseInvoiceResult, persistirFacturaTimbrada } from "./persistencia.ts";
import { emitirYActualizar } from "./emitir.ts";
import { validarProformasVigentes } from "./proformasVigentes.ts";
import { promoverFactura } from "../facturapi-recuperar-claim/promoverFactura.ts";

const uuid = "12345678-1234-1234-1234-123456789ABC";
const xml = (id = uuid) => `<cfdi:Comprobante><cfdi:Receptor UsoCFDI="S01"/><tfd:TimbreFiscalDigital UUID="${id}"/></cfdi:Comprobante>`;
function fakeDb(errorStorage = false) {
  const state: Record<string, unknown> = { id: "f1", organization_id: "org1", deleted_at: null, facturapi_id: "PENDING:1", uso_cfdi: "G03" };
  let patch: Record<string, unknown> = {};
  let matched = true;
  const events: Array<Record<string, unknown>> = [];
  const chain = {
    update(p: Record<string, unknown>) { patch = p; matched = true; return chain; },
    eq(k: string, v: unknown) { if (state[k] !== v) matched = false; return chain; },
    is(k: string, v: null) { return chain.eq(k, v); },
    select() { return chain; },
    maybeSingle() { if (!matched) return Promise.resolve({ data: null, error: null }); Object.assign(state, patch); return Promise.resolve({ data: { id: "f1" }, error: null }); },
    insert(row: Record<string, unknown>) { events.push(row); return Promise.resolve({ error: null }); },
  };
  const tables: Record<string, Array<Record<string, unknown>>> = { conceptos_factura: [], proformas: [] };
  function selectRows(rows: Array<Record<string, unknown>>) {
    let filtered = rows;
    const query = {
      select() { return query; },
      eq(key: string, value: unknown) { filtered = filtered.filter((row) => row[key] === value); return query; },
      is(key: string, value: null | boolean) { filtered = filtered.filter((row) => row[key] === value); return query; },
      in(key: string, values: unknown[]) { filtered = filtered.filter((row) => values.includes(row[key])); return query; },
      then(resolve: (result: { data: Array<Record<string, unknown>>; error: null }) => unknown) {
        return Promise.resolve({ data: filtered, error: null }).then(resolve);
      },
    };
    return query;
  }
  const uploads: unknown[] = [];
  const storage = { from: (bucket: string) => ({
    upload(path: string, bytes: Uint8Array, opts?: { contentType?: string; upsert?: boolean }) {
      uploads.push({ bucket, path, xml: new TextDecoder().decode(bytes), opts, claim: state.facturapi_id });
      return Promise.resolve({ data: null, error: errorStorage ? { message: "storage_error" } : null });
    },
  }) };
  const rpc = (name: string, row: Record<string, unknown>) => {
    events.push({ name, ...row });
    return Promise.resolve({ error: null });
  };
  return { client: { from: (table: string) => table in tables ? selectRows(tables[table]) : chain, storage, rpc }, state, events, tables, uploads };
}
const factura = { id: "f1", cliente_id: "c1", organization_id: "org1", uso_cfdi: "G03", serie: "A", numero: "BORRADOR-1", facturapi_id: "PENDING:1", facturapi_claim_at: null };
const invoice = { id: "remote1", uuid, use: "G03", series: "A", folio_number: 1 };

Deno.test("XML uso CFDI: UUID diferente o faltante no altera la identidad fiscal", () => {
  assertEquals(usoCfdiDesdeXml(xml(), uuid), "S01");
  assertEquals(usoCfdiDesdeXml(xml("87654321-1234-1234-1234-123456789ABC"), uuid), null);
  assertEquals(usoCfdiDesdeXml('<cfdi:Receptor UsoCFDI="S01"/>', uuid), null);
  assertEquals(resolverUsoCfdiEfectivo(null, " s01 "), { uso: "S01", fuente: "respuesta" });
  assertEquals(resolverUsoCfdiEfectivo(null, undefined), { uso: null, fuente: null });
});

Deno.test("emisión: respuesta G03 y XML S01 del mismo UUID persisten S01 y dejan solicitado en bitácora", async () => {
  const db = fakeDb();
  const error = await persistirFacturaTimbrada({ supabase: db.client, factura, facturaId: "f1", user: { id: "u1" }, claim: { claimTag: "PENDING:1" }, ctx: { uso_cfdi: "G03" }, ambiente: "sandbox" } as never,
    parseInvoiceResult(invoice, { serie: "A" } as never), { status: "ok", path: "org1/emitidas/test.xml", usoCfdi: usoCfdiDesdeXml(xml(), uuid) });
  assertEquals(error, null);
  assertEquals(db.state.uso_cfdi, "S01");
  assertEquals(db.events.length, 1);
  assertEquals(db.events[0].name, "registrar_bitacora");
  assertEquals(db.events[0].p_accion, "facturapi_emitida");
  assertEquals(db.events[0].p_entidad_id, "f1");
  const detalles = db.events[0].p_detalles as Record<string, unknown>;
  assertEquals(detalles.uso_cfdi_solicitado, "G03");
  assertEquals(detalles.uso_cfdi_efectivo, "S01");
});

Deno.test("respaldo: extrae uso efectivo del XML validado sin cambiar el resultado REP", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = () => Promise.resolve(new Response(xml(), { status: 200 }));
  try {
    const db = fakeDb();
    const emitida = await respaldarXmlTimbrado({ supabase: db.client, apiKey: "fixture", facturapiId: "remote1", organizationId: "org1", uuid, folder: "emitidas" });
    assertEquals(emitida.usoCfdi, "S01");
    const rep = await respaldarXmlTimbrado({ supabase: db.client, apiKey: "fixture", facturapiId: "remote1", organizationId: "org1", uuid, folder: "rep" });
    assertEquals("usoCfdi" in rep, false);
  } finally { globalThis.fetch = originalFetch; }
});

Deno.test("recuperación: XML del mismo UUID sincroniza uso y mantiene compare-and-set del claim", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = () => Promise.resolve(new Response(xml(), { status: 200 }));
  try {
    for (const claim of ["PENDING:1", "PENDING:otro"]) {
      const db = fakeDb(); db.state.facturapi_id = claim;
      const result = await promoverFactura({ supabase: db.client, factura, match: invoice, claimTag: "PENDING:1", user: { id: "u1" }, ambiente: "sandbox", apiKey: "fixture" } as never);
      assertEquals(result.status, claim === "PENDING:1" ? 200 : 409);
      assertEquals(db.state.uso_cfdi, claim === "PENDING:1" ? "S01" : "G03");
    }
  } finally { globalThis.fetch = originalFetch; }
});


Deno.test("emisión exitosa con XML distinto informa ambos usos sin reintento; sin XML omite efectivo", async () => {
  const originalFetch = globalThis.fetch;
  try {
    const path = "org1/emitidas/" + uuid + ".xml";
    for (const escenario of ["ok", "sin_xml", "sin_storage"]) {
      const xmlDisponible = escenario !== "sin_xml";
      globalThis.fetch = () => Promise.resolve(xmlDisponible ? new Response(xml()) : new Response("unavailable", { status: 503 }));
      const db = fakeDb(escenario === "sin_storage");
      const enviados: unknown[] = [];
      const ctx = {
        serie: "A", uso_cfdi: "G03", metodo_pago: "PUE", forma_pago: "03", moneda: "MXN", tipo_cambio: 1,
        receptor: { legal_name: "Fixture", tax_id: "AAA010101AAA", tax_system: "601", address: { zip: "64000" } },
        conceptos: [{ descripcion: "Prueba", cantidad: 1, precio_unitario: 100, clave_sat: "78101800", clave_unidad: "E48" }],
        external_id: "PENDING:1",
      };
      const res = await emitirYActualizar({
        supabase: db.client, apiKey: "fixture", ambiente: "sandbox", ctx, factura, facturaId: "f1", user: { id: "u1" },
        claim: { claimTag: "PENDING:1", release: () => { throw new Error("No liberar un timbre confirmado"); } },
        facturapi: { invoices: { create: (payload: unknown) => { enviados.push(payload); return Promise.resolve(invoice); } } },
      } as never);
      assertEquals(res.status, 200);
      const body = await res.json();
      assertEquals(body.uuid, uuid);
      assertEquals(db.uploads, xmlDisponible ? [{
        bucket: "facturas", path, xml: xml(), opts: { contentType: "application/xml", upsert: true }, claim: "PENDING:1",
      }] : []);
      assertEquals(body.xml_backup, escenario === "ok"
        ? { status: "ok", path, usoCfdi: "S01" }
        : xmlDisponible
        ? { status: "error", path: null, error: "storage_error", usoCfdi: "S01" }
        : { status: "error", path: null, error: "facturapi_503" });
      assertEquals(db.state.factura_xml_backup_path, escenario === "ok" ? path : null);
      assertEquals(db.state.facturapi_id, "remote1");
      assertEquals(db.state.uuid_fiscal, uuid);
      assertEquals(body.uso_cfdi_solicitado, "G03");
      assertEquals(body.uso_cfdi_efectivo, xmlDisponible ? "S01" : undefined);
      assertEquals(body.fuente_uso_cfdi, xmlDisponible ? "xml" : undefined);
      assertEquals(db.state.uso_cfdi, xmlDisponible ? "S01" : "G03");
      assertEquals(enviados.length, 1);
      assertEquals((enviados[0] as { idempotency_key: string }).idempotency_key, "PENDING:1");
    }
  } finally { globalThis.fetch = originalFetch; }
});

Deno.test("mock de orígenes: aplica empresa, factura y deleted_at sin ocultar proformas canceladas", async () => {
  const db = fakeDb();
  db.tables.conceptos_factura.push(
    { factura_id: "f1", organization_id: "otra", deleted_at: null, proforma_id_origen: "p1" },
    { factura_id: "otra", organization_id: "org1", deleted_at: null, proforma_id_origen: "p1" },
    { factura_id: "f1", organization_id: "org1", deleted_at: "2026-10-11", proforma_id_origen: "p1" },
  );
  db.tables.proformas.push({ id: "p1", organization_id: "org1", deleted_at: null, estado_proforma: "cancelada" });
  assertEquals(await validarProformasVigentes(db.client as never, factura as never), null);
  db.tables.conceptos_factura.push({ factura_id: "f1", organization_id: "org1", deleted_at: null, proforma_id_origen: "p1" });
  const cancelada = await validarProformasVigentes(db.client as never, factura as never);
  assertEquals(cancelada?.status, 409);
  assertEquals((await cancelada!.json()).error, "LC_PROFORMA_CANCELADA");
  db.tables.proformas[0].deleted_at = "2026-10-11";
  const eliminada = await validarProformasVigentes(db.client as never, factura as never);
  assertEquals(eliminada?.status, 409);
  assertEquals((await eliminada!.json()).error, "proforma_no_disponible");
});
