import { strict as assert } from "node:assert";
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.120.1";
import { type Link } from "./client.ts";
import type { SourceData } from "./contract.ts";
import { deliver } from "./delivery.ts";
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
  const client = createClient("http://127.0.0.1:1", "mock", {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: () => Promise.reject(new Error("Unexpected network access in PDF test")) },
  });
  const stub = {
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
  };
  const db = new Proxy(client, {
    get(target, prop) {
      if (prop === "storage" || prop === "rpc" || prop === "from") return stub[prop];
      return Reflect.get(target, prop);
    },
  });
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

export { doc, id, org, path, pdf, row, samplePdf, setup, source, transport };
