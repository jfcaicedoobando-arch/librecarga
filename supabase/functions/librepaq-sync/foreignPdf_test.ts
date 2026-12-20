import { strict as assert } from "node:assert";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.120.1";
import { type Link } from "./client.ts";
import type { SourceData } from "./contract.ts";
import { deliver } from "./delivery.ts";
import { MAX_PDF, pdfSupport } from "./pdf.ts";
import { sourceForDelivery } from "./sources.ts";

const org = "c0000000-0000-4000-8000-000000000001";
const source = "c0000000-0000-4000-8000-000000000002";
const id = "c0000000-0000-4000-8000-000000000003";
const link: Link = {
  org,
  company: "empresa",
  rfc: "",
  cutoff: "2026-01-01",
  credential: "synthetic",
  modified_at: "",
  state: "active",
  revision: 1, suspended: false, remote_suspended: false,
  cursor_seq: 0,
};
const row = { id, kind: "purchase" as const, source, version: 1, attempts: 1, payload: null };
const doc = {
  date: "2026-02-10",
  currency: "USD",
  amount: 17,
  rate: 20,
  reference: "A-34",
  state: "active",
  foreign: true,
} satisfies SourceData;
function samplePdf(marker = "A") {
  let body = "%PDF-1.7\n% " + marker + "\n";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >>",
  ];
  const offsets = objects.map((value, n) => {
    const index = body.length;
    body += (n + 1) + " 0 obj\n" + value + "\nendobj\n";
    return String(index).padStart(10, "0") + " 00000 n \n";
  });
  return body + "xref\n0 4\n0000000000 65535 f \n" + offsets.join("") +
    "trailer\n<< /Size 4 /Root 1 0 R >>\nstartxref\n" + body.length + "\n%%EOF\n";
}
const pdf = (marker = "A", type = "application/pdf") =>
  new Blob([samplePdf(marker)], { type });
const path = org + "/cfdi/" + source + "/factura-original.pdf";
function setup() {
  const config = {
    raw: { ...doc, _pdf: path } as Record<string, unknown>,
    pdf: pdf(),
    size: pdf().size,
    status: 200,
    downloads: 0,
    rpc: 0,
  };
  const writes: Array<Record<string, unknown>> = [];
  const paths: string[] = [];
  const db = {
    rpc: (fn: string, args: Record<string, string>) => {
      config.rpc++;
      assert.equal(fn, "lp_source");
      assert.equal(args.p_org, org);
      assert.equal(args.p_source, source);
      return { data: config.raw, error: null };
    },
    storage: {
      from: (name: string) => {
        assert.equal(name, "facturas");
        return {
          info: (p: string) => {
            paths.push(p);
            return config.status === 200
              ? { data: { size: config.size }, error: null }
              : { data: null, error: { message: "Storage", status: config.status } };
          },
          download: (p: string, _: unknown, options: RequestInit) => {
            assert.equal(options.cache, "no-store");
            config.downloads++;
            assert.equal(p, paths.at(-1));
            return { data: config.pdf, error: null };
          },
        };
      },
    },
    from: (name: string) => {
      assert.ok(["lp_outbox", "lp_connections"].includes(name));
      return {
        select: () => ({ eq() { return this; }, maybeSingle: () => ({ data: { org } }) }),
        update: (change: Record<string, unknown>) => {
          writes.push(change);
          const query = {
            eq: () => query,
            select: () => query,
            single: () => ({ data: { id }, error: null }),
            data: { id },
            error: null,
          };
          return query;
        },
      };
    },
  } as unknown as SupabaseClient;
  return {
    config,
    writes,
    paths,
    db,
    prepare: (kind = "purchase") => sourceForDelivery(db, org, kind, source, link.cutoff),
  };
}
type Transport = (path: string, init: RequestInit) => Promise<Response> | Response;
type Delivery = Parameters<typeof deliver>[2];
async function transport(db: SupabaseClient, event: Delivery, handle: Transport, delivered = true) {
  const originalFetch = globalThis.fetch;
  const originalEnv = Deno.env.get;
  try {
    Deno.env.get = () => "https://bridge.example.test";
    globalThis.fetch = async (url, init) => {
      const target = new URL(String(url));
      assert.equal(target.origin, "https://bridge.example.test");
      return await handle(target.pathname, init!);
    };
    assert.equal(await deliver(db, link, event), delivered);
  } finally {
    globalThis.fetch = originalFetch;
    Deno.env.get = originalEnv;
  }
}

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
