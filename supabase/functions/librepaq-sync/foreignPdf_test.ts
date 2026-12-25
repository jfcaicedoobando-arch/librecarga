import { strict as assert } from "node:assert";
import { doc, id, org, path, pdf, row, samplePdf, setup, source, transport } from "./foreignPdf.fixture.ts";
import { MAX_PDF, pdfSupport } from "./pdf.ts";

Deno.test("PDF de facturas y NC extranjeras abre sólo el documento privado, sin revelar URL ni PDF en el snapshot", async () => {
  for (const kind of ["purchase", "purchase_credit"]) {
    const f = setup();
    const key = org + "/" + (kind === "purchase" ? "cfdi" : "nc") + "/" + source + "/documento.pdf";
    f.config.raw._pdf = "https://anterior.invalid/storage/v1/object/sign/facturas/" + key + "?token=old";
    const result = await f.prepare(kind);
    assert.deepEqual(f.paths, [key]);
    assert.equal(result.pdf, f.config.pdf);
    assert.deepEqual(result.data, { ...doc, support: await pdfSupport(f.config.pdf) });
  }
});
Deno.test("Un PDF sin soporte verificable se envía a revisión sin huella", async () => {
  const f = setup();
  f.config.raw.support = "texto anterior";
  for (
    const invalid of [
      null,
      "https://otro.invalid/sin-archivo.pdf",
      path.replace(org, source),
      path.replace(source, id),
      path.replace("/cfdi/", "/nc/"),
      path.replace("/factura-original", "/carpeta/factura"),
      path.replace("/factura-original", "/%2e%2e/factura"),
    ]
  ) {
    f.config.raw._pdf = invalid;
    const result = await f.prepare();
    assert.equal(result.pdf, undefined);
    assert.equal(result.data.support, undefined);
    assert.match(result.data.issue!, /PDF/);
  }
  assert.equal(f.paths.length, 0);
  f.config.raw._pdf = path;
  f.config.size = MAX_PDF + 1;
  assert.equal((await f.prepare()).pdf, undefined);
  assert.equal(f.config.downloads, 0);
  f.config.size = 30;
  for (
    const invalid of [
      pdf("A", "application/octet-stream"),
      new Blob(["%PDF-1.4\ntruncado!"], { type: "application/pdf" }),
      new Blob(["%PDF-1.4\ntexto sin objetos\n%%EOF"], { type: "application/pdf" }),
      new Blob([samplePdf().replace(/startxref\n\d+/, "startxref\n1")], { type: "application/pdf" }),
      new Blob(["incorrecto     %%EOF"], { type: "application/pdf" }),
    ]
  ) {
    f.config.pdf = invalid;
    assert.equal((await f.prepare()).data.support, undefined);
  }
  f.config.status = 404;
  assert.ok((await f.prepare()).data.issue);
  f.config.status = 503;
  await assert.rejects(f.prepare(), /consultar el respaldo/);
});
Deno.test("Un UUID vacío de una compra extranjera se omite al presentar el PDF", async () => {
  const f = setup();
  f.config.raw.uuid = "   ";
  const result = await f.prepare();
  assert.equal(result.data.foreign, true);
  assert.equal(result.data.uuid, undefined);
  assert.equal(result.pdf, f.config.pdf);
});
Deno.test("Una compra con UUID y sólo PDF llega como incidencia de XML, sin enviar ni abrir el PDF", async () => {
  const f = setup();
  f.config.raw.uuid = id;
  await transport(f.db, row, (_route, init) => {
    assert.equal(new Headers(init.headers).get("Content-Type"), "application/json");
    const { data } = JSON.parse(String(init.body));
    assert.equal(data.foreign, false);
    assert.equal(data.uuid, id);
    assert.match(data.issue, /Falta el XML/);
    assert.equal(data.support, undefined);
    return Response.json({ id, status: "blocked" });
  });
  assert.deepEqual(f.paths, []);
});
Deno.test("Otros eventos no exportan el identificador privado ni leen el PDF", async () => {
  const f = setup();
  const cases = [
    ["purchase", "cancelled", true], ["purchase", "excluded", true],
    ["payment", "active", true], ["purchase", "excluded", false],
  ] as const;
  for (const [kind, state, foreign] of cases) {
    Object.assign(f.config.raw, { state, foreign });
    const result = await f.prepare(kind);
    assert.equal(result.pdf, undefined);
    assert.equal("_pdf" in result.data, false);
  }
  assert.deepEqual(f.paths, []);
});
Deno.test("La primera entrega usa multipart con el Blob original y guarda únicamente la huella", async () => {
  const f = setup();
  let requests = 0;
  await transport(f.db, row, async (route, init) => {
    requests++;
    assert.equal(route, "/v1/events");
    assert.equal(init.method, "POST");
    assert.equal(new Headers(init.headers).has("Content-Type"), false);
    const form = init.body;
    assert.ok(form instanceof FormData);
    const event = JSON.parse(String(form.get("event")));
    assert.equal(event.id, id);
    assert.deepEqual(f.writes[0], { payload: event.data });
    assert.equal(event.data.support, await pdfSupport(f.config.pdf));
    assert.deepEqual(Array.from(form.keys()), ["event", "pdf"]);
    const attached = form.get("pdf");
    assert.ok(attached instanceof Blob);
    assert.equal((attached as File).name, "original.pdf");
    assert.equal(attached.type, "application/pdf");
    assert.equal(await attached.text(), await f.config.pdf.text());
    return Response.json({ id, status: "pending" });
  });
  assert.equal(requests, 1);
  assert.equal(f.config.downloads, 1);
});
Deno.test("Snapshot: acuse remoto perdido, PDF sustituido y reenvío de bytes originales", async () => {
  const f = setup();
  const frozen = { ...doc, support: (await pdfSupport(f.config.pdf))! };
  const retry = { ...row, attempts: 2, payload: frozen };
  await transport(f.db, retry, (route, init) => {
    assert.equal(route, "/v1/events/" + id);
    assert.equal(init.method, "GET");
    return Response.json({ id, status: "approved", poliza_id: "pol_fija" });
  });
  assert.equal(f.config.rpc, 0);
  assert.equal(f.config.downloads, 0);
  const missing = () => Response.json({ error: "LC_NOT_FOUND" }, { status: 404 });
  f.config.pdf = pdf("Reemplazo");
  await transport(f.db, retry, (route) => {
    assert.equal(route, "/v1/events/" + id);
    return missing();
  }, false);
  assert.equal(f.writes.at(-1)?.reason, "LC_PDF_ORIGINAL_CHANGED");
  f.config.pdf = pdf();
  f.config.raw.amount = 100;
  let posts = 0;
  await transport(f.db, retry, (route, init) => {
    if (route !== "/v1/events") return missing();
    posts++;
    assert.ok(init.body instanceof FormData);
    assert.deepEqual(JSON.parse(String(init.body.get("event"))).data, frozen);
    return Response.json({ id, status: "pending" });
  });
  assert.equal(posts, 1);
});
Deno.test("El intento sin PDF conserva contenido JSON y motiva expresamente la revisión", async () => {
  const f = setup();
  f.config.raw._pdf = null;
  let sends = 0;
  await transport(f.db, row, (_route, init) => {
    sends++;
    assert.equal(new Headers(init.headers).get("Content-Type"), "application/json");
    const event = JSON.parse(String(init.body));
    assert.equal(event.data.support, undefined);
    assert.match(event.data.issue, /PDF/);
    return Response.json({ id, status: "blocked" });
  });
  assert.equal(sends, 1);
});
Deno.test("Una compra congelada con UUID recupera su acuse o requiere otra versión, sin enviar el PDF", async () => {
  for (const kind of ["purchase", "purchase_credit"] as const) {
    for (const uuid of [undefined, id]) {
      const f = setup();
      const payload = { ...doc, support: (await pdfSupport(f.config.pdf))!, uuid };
      const event = { ...row, kind, payload };
      f.config.raw.uuid = id;
      await transport(f.db, event, (route, init) => {
        assert.equal(route, "/v1/events/" + id);
        assert.equal(init.method, "GET");
        return Response.json({ id, status: "linked", poliza_id: "pol_existente" });
      });
      assert.equal(f.writes.at(-1)?.poliza_id, "pol_existente");
      await transport(f.db, event, (route, init) => {
        assert.equal(route, "/v1/events/" + id);
        assert.equal(init.method, "GET");
        return Response.json({ error: "LC_NOT_FOUND" }, { status: 404 });
      }, false);
      assert.equal(f.writes.at(-1)?.reason, "LC_CFDI_REQUIRES_NEW_VERSION");
      assert.equal(f.writes.at(-1)?.status, "failed");
      assert.equal(f.config.downloads, 0);
      assert.equal(f.writes.some((write) => "payload" in write), false);
    }
  }
});
