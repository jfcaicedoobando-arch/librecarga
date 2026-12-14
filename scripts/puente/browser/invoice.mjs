import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { address, call, fixture, login } from "../local-fixtures.mjs";
import { sql } from "../local-docker.mjs";
import { jwt } from "../local-config.mjs";

export const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");

export async function invoice(page) {
  const id = randomUUID(), folio = "UI-" + id.slice(0, 8).toUpperCase(), org = fixture.org;
  const file = org + "/cfdi/" + id + "/factura-" + folio + ".pdf";
  const { access_token: token } = await login("lc", "lc-admin");
  const post = async (route, body, method = "POST") => {
    const r = await call("lc", "/rest/v1/" + route, { method, body, token });
    assert.ok(r.status >= 200 && r.status < 300, route + " " + r.status + " " + (r.data?.message || ""));
  };
  const pdfPage = await page.context().newPage();
  await pdfPage.setContent(`<h1>Synthetic Pacific Freight</h1><h2>Invoice ${folio}</h2>
    <p>Testing only · US-PC-827 · 2026-11-23</p>
    <p>Ocean freight ELIMP00827 · USD 123.45 · 18.50 MXN/USD</p>`);
  const pdf = await pdfPage.pdf();
  await pdfPage.close();
  await post("proveedor_facturas", {
    id,
    organization_id: org,
    proveedor_id: "83380000-0000-4000-8000-000000000824",
    proveedor_nombre: "Synthetic Pacific Freight",
    categoria_presupuesto_id: "83380000-0000-4000-8000-000000000826",
    embarque_id: "83380000-0000-4000-8000-000000000825",
    folio_proveedor: folio,
    fecha_emision: "2026-11-23",
    moneda: "USD",
    tipo_cambio_usd: 18.5,
    subtotal: 123.45,
    iva: 0,
    total: 123.45,
    estado: "Vigente",
  });
  await post("proveedor_facturas_conceptos", {
    organization_id: org,
    proveedor_factura_id: id,
    descripcion: "Flete marítimo internacional",
    cantidad: 1,
    monto: 123.45,
    iva: 0,
  });
  await post("rpc/aprobar_factura_proveedor", {
    p_id: id,
    p_aprobar: true,
    p_expected_updated_at: sql("lc", "SELECT updated_at FROM proveedor_facturas WHERE id='" + id + "'"),
    p_motivo: "Factura sintética para la prueba de la interfaz",
  });
  const attach = async () => {
    const put = await fetch(address("lc") + "/storage/v1/object/facturas/" + file, {
      method: "POST",
      headers: { apikey: jwt("anon"), Authorization: "Bearer " + token, "Content-Type": "application/pdf" },
      body: pdf,
    });
    assert.ok(put.ok, "Adjunto local " + put.status);
    await post(
      "proveedor_facturas?id=eq." + id + "&organization_id=eq." + org,
      { archivo_pdf_url: file },
      "PATCH",
    );
  };
  return { id, folio, attach, hash: sha(pdf) };
}
