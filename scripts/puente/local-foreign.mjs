import { assertPosting } from "./local-posting.mjs";
// Tras local-review-collection.mjs cancel. --prepare sólo captura la fuente, sin llamar a ninguna Edge.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { jwt } from "./local-config.mjs";
import { assertLocalDocker, docker, net, paq, sql } from "./local-docker.mjs";
import { fixture, login, address, call } from "./local-fixtures.mjs";

const { org, company } = fixture;
const invoice = "83380000-0000-4000-8000-000000000827";
const supplier = "83380000-0000-4000-8000-000000000824";
const shipment = "83380000-0000-4000-8000-000000000825";
const category = "83380000-0000-4000-8000-000000000826";
const folio = "PC-FOREIGN-827";
const day = "2026-11-22";
const path = org + "/cfdi/" + invoice + "/factura-PC-FOREIGN-827.pdf";

function invoicePdf() {
  const stream = "BT /F1 13 Tf 40 740 Td (Invoice " + folio + " - USD 2000.00 - Rate 18.50 MXN) Tj ET\n";
  const objects = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Length " + Buffer.byteLength(stream) + " >>\nstream\n" + stream + "endstream"];
  let body = "%PDF-1.4\n";
  const offsets = [0];
  for (const [i, obj] of objects.entries()) {
    offsets.push(Buffer.byteLength(body));
    body += (i + 1) + " 0 obj\n" + obj + "\nendobj\n";
  }
  const xref = Buffer.byteLength(body);
  body += "xref\n0 6\n0000000000 65535 f \n";
  for (const offset of offsets.slice(1)) body += String(offset).padStart(10, "0") + " 00000 n \n";
  return Buffer.from(body + "trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n" + xref + "\n%%EOF\n", "ascii");
}
const pdf = invoicePdf();
const hash = createHash("sha256").update(pdf).digest("hex");
const prepare = process.argv[2] === "--prepare";
assert.ok(process.argv.length === 2 || (process.argv.length === 3 && prepare), "Uso: local-foreign.mjs [--prepare]");
assertLocalDocker();
assert.equal(docker(["network", "inspect", "--format", "{{.Internal}}", net]).stdout.trim(), "true");
for (const key of ["lc", "lp"]) {
  assert.equal((await call(key, "/auth/v1/health")).status, 200);
  assert.equal(sql(key, "SHOW cron.launch_active_jobs"), "off");
}
const [admin, accountant, other] = await Promise.all([login("lc", "lc-admin"), login("lp", "lp-contador"), login("lp", "lp-owner-b")]);
async function lc(route, body, method = "POST") {
  const result = await call("lc", route, { method, token: admin.access_token, body });
  assert.ok(result.status >= 200 && result.status < 300, route + " HTTP " + result.status + " " + (result.data?.message ?? result.data?.error ?? ""));
  return result.data;
}
const edge = (action, extra = {}) => lc("/functions/v1/librepaq-sync", { action, org, ...extra });
const source = () => sql("lc", "SELECT estado_aprobacion FROM proveedor_facturas WHERE organization_id='" + org + "' AND id='" + invoice + "'");
assert.equal(sql("lc", "SELECT count(*) FROM public.facturas WHERE numero='PC724' AND organization_id='" + org + "'"), "1");
sql("lc", [
  "BEGIN; SET LOCAL ROLE postgres;",
  "INSERT INTO proveedores(id,organization_id,nombre,categoria,tipo,origen_proveedor,pais) VALUES('" + supplier + "','" + org + "','Synthetic Pacific Freight','Logistico','Naviera','Extranjero','Estados Unidos') ON CONFLICT(id) DO NOTHING;",
  "INSERT INTO presupuesto_categorias(id,organization_id,nombre) VALUES('" + category + "','" + org + "','Flete extranjero PC827') ON CONFLICT(id) DO NOTHING;",
  "INSERT INTO embarques(id,organization_id,cliente_id,expediente,modo,tipo,estado,tipo_cambio_usd) VALUES('" + shipment + "','" + org + "','83380000-0000-4000-8000-000000000721','ELIMP00827','Marítimo','Importación','Confirmado',18.5) ON CONFLICT(id) DO NOTHING;",
  "COMMIT;",
].join("\n"));
const object = address("lc") + "/storage/v1/object/facturas/" + path;
const headers = { apikey: jwt("anon"), Authorization: "Bearer " + admin.access_token };
if (!source()) {
  await lc("/rest/v1/proveedor_facturas", {
    id: invoice, organization_id: org, proveedor_id: supplier, proveedor_nombre: "Synthetic Pacific Freight",
    categoria_presupuesto_id: category, embarque_id: shipment, folio_proveedor: folio, fecha_emision: day,
    moneda: "USD", tipo_cambio_usd: 18.5, subtotal: 2000, iva: 0, total: 2000, estado: "Vigente",
  });
}
let objectRead = await fetch(object, { headers });
if (!objectRead.ok) {
  const put = await fetch(object, { method: "POST", headers: { ...headers, "content-type": "application/pdf" }, body: pdf });
  assert.ok(put.ok, "Storage LC: " + put.status + " " + (await put.text()).slice(0,220));
  objectRead = await fetch(object, { headers });
}
assert.ok(objectRead.ok);
assert.equal(objectRead.headers.get("content-type")?.split(";")[0], "application/pdf");
assert.deepEqual(Buffer.from(await objectRead.arrayBuffer()), pdf);
if (source() === "pendiente") {
  if (sql("lc", "SELECT count(*) FROM proveedor_facturas_conceptos WHERE proveedor_factura_id='" + invoice + "'") === "0") {
    await lc("/rest/v1/proveedor_facturas_conceptos", { organization_id: org, proveedor_factura_id: invoice,
      descripcion: "Flete marítimo internacional", cantidad: 1, monto: 2000, iva: 0 });
  }
  const updated = sql("lc", "SELECT updated_at FROM proveedor_facturas WHERE id='" + invoice + "'");
  await lc("/rest/v1/rpc/aprobar_factura_proveedor", { p_id: invoice, p_aprobar: true, p_expected_updated_at: updated, p_motivo: "Compra de flete extranjera sintética" });
  if (!prepare) {
    // El PDF subido aún no está vinculado. El puente debe tomar sólo el adjunto explícito.
    assert.equal((await edge("sync")).failed, 0);
    assert.equal(sql("lp", "SELECT count(*) FROM lc_proposals WHERE source='" + invoice +
      "' AND status='blocked' AND reason ILIKE '%PDF%' AND poliza_id IS NULL AND data->>'support' IS NULL"), "1");
  }
  await lc("/rest/v1/proveedor_facturas?id=eq." + invoice + "&organization_id=eq." + org, { archivo_pdf_url: path }, "PATCH");
}
assert.equal(source(), "aprobada");
assert.equal(sql("lc", "SELECT archivo_xml_url IS NULL AND uuid_fiscal IS NULL AND archivo_pdf_url='" + path + "' FROM proveedor_facturas WHERE id='" + invoice + "'"), "t");
if (prepare) { console.log("Fuente LC aprobada con PDF privado verificado, bytes", pdf.length, "sha256", hash); process.exit(0); }

assert.equal((await edge("status")).link.state, "active");
const status = () => sql("lp", "SELECT status FROM lc_proposals WHERE company_id='" + company + "' AND source='" + invoice + "' AND kind='purchase' ORDER BY version DESC LIMIT 1");
const retryOnly = status() === "approved";
const balances = () => edge("reconciliation", { period: "2026-11-30" });
const prior = await balances();
const event = sql("lc", "SELECT id FROM lp_outbox WHERE org='" + org + "' AND kind='purchase' AND source='" + invoice + "' ORDER BY version DESC LIMIT 1");
assert.match(event, /^[0-9a-f-]{36}$/);
if (status() === "blocked") {
  docker(["kill", "--signal", "SIGUSR2", "pc-lp-gateway"]);
  assert.equal((await edge("sync")).failed, 1);
  assert.equal(status(), "pending");
  assert.equal(sql("lc", "SELECT status FROM lp_outbox WHERE id='" + event + "'"), "retry");
  await edge("retry", { id: event });
}
await edge("sync");
assert.equal(sql("lc", "SELECT status FROM lp_outbox WHERE id='" + event + "'"), status());
assert.equal(status(), retryOnly ? "approved" : "pending");
if (!retryOnly) {
  const queued = await balances();
  assertPosting(event, null);
  assert.deepEqual(queued.actual, prior.actual, "Recibir no debe contabilizar");
  assert.equal(queued.expected.cxp - queued.actual.cxp, 37000);
  assert.equal(queued.expected.costs - queued.actual.costs, 37000);
}
const child = spawnSync("bun", ["tests/librecarga-foreign-e2e.ts"], {
  cwd: paq, timeout: 90000, windowsHide: true, encoding: "utf8",
  env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP, USERPROFILE: process.env.USERPROFILE,
    LP_BRIDGE_E2E_TOKEN: accountant.access_token, LP_BRIDGE_OTHER_TOKEN: other.access_token, LP_BRIDGE_E2E_KEY: jwt("anon"),
    LP_FOREIGN_EVENT: event, LP_FOREIGN_SHA: hash, LP_FOREIGN_BYTES: String(pdf.length) },
});
if (child.status !== 0) throw Error(("Revisión LP: " + (child.error?.message || child.stderr)).replaceAll(accountant.access_token, "[sesión]").replaceAll(other.access_token, "[sesión]").slice(-2200));
const receipt = JSON.parse(child.stdout.trim());
await edge("sync");
await edge("sync");
const ack = sql("lc", "SELECT poliza_id FROM lp_outbox WHERE id='" + event + "' AND status='approved'");
assert.equal(ack, receipt.poliza);
assertPosting(event, 37000);
assert.equal(sql("lp", "SELECT count(*) FROM lc_proposals WHERE company_id='" + company + "' AND kind='purchase' AND source='" + invoice + "' AND poliza_id IS NOT NULL"), "1");
const after = await balances();
assert.deepEqual(after.actual, after.expected);
if (!retryOnly) {
  assert.equal(after.actual.cxp - prior.actual.cxp, 37000);
  assert.equal(after.actual.costs - prior.actual.costs, 37000);
}
console.log(JSON.stringify({ factura: invoice, evento: event, ...receipt, acuse: ack, importeUSD: 2000, paridad: 18.5, totalMXN: 37000, saldos: after.actual, reintento: retryOnly }));
