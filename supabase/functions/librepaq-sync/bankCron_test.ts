import { strict as assert } from "node:assert";
import { type Link, type SupabaseClient } from "./client.ts";
import { synchronizeAll } from "./delivery.ts";
import { id, org } from "./foreignPdf.fixture.ts";

function simulation() {
  const link: Link = {
    org, company: "demo", state: "paused", credential: "test", rfc: "AAA010101AAA", cutoff: "2026-01-01",
    revision: 1, modified_at: "", suspended: false, remote_suspended: false, conciliacion_2027: true, cursor_seq: 0,
  };
  const statement = {
    id, org, from: "2026-10-01", status: "review", version: 2, support: "demo", lines: [],
  };
  const job = {
    statement, lease: "local", company: link.company, rfc: link.rfc,
    binding: "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08",
  };
  const jobs: typeof job[] = [];
  const calls: string[] = [];
  const errors: unknown[] = [];
  const db = {
    from(table: string) {
      const query = {
        update: () => query, select: () => query, eq: () => query, is: () => query, in: () => query,
        order: () => table === "lp_connections" ? { data: [link] } : { limit: () => ({ data: [] }) },
        single: () => ({ data: link }),
        maybeSingle: () => ({ data: table === "configuracion" ? { valor: link.rfc } : link }),
      };
      return query;
    },
    rpc(name: string, args: Record<string, unknown>) {
      calls.push(name);
      if (name === "lp_bank_next") return { data: jobs.shift() ?? null };
      if (name === "lp_bank_ack") errors.push(args.p_error);
      if (name === "lp_technical_counts") return { data: { queued: 181, failed: 0 } };
      return { data: true };
    },
  } as unknown as SupabaseClient;
  return { db, link, calls, job, jobs, errors };
}

Deno.test("el cron en pausa separa los fallos bancarios y el catálogo de la cola contable", async () => {
  const { db, link, job, jobs, calls, errors } = simulation();
  const fetch = globalThis.fetch;
  const get = Deno.env.get;
  try {
    Deno.env.get = () => "https://bridge.example.test";
    let recover = false;
    const paths: string[] = [];
    globalThis.fetch = (url) => {
      const path = new URL(String(url)).pathname;
      paths.push(path);
      if (path === "/v1/status") {
        return Promise.resolve(Response.json({ suspended: false, pending: 0, blocked: 0, rejected: 0, bankCatalog: true }));
      }
      if (path === "/v1/document-capabilities") {
        return Promise.resolve(Response.json({ ...link, bankStatements: 1, bankDocuments: 1 }));
      }
      if (path === "/v1/bank-accounts") return Promise.resolve(Response.json({ accepted: recover }));
      if (path === "/v1/bank-statements") {
        return Promise.resolve(Response.json({
          ...job.statement, version: recover ? 2 : 1, receivedAt: "2026-12-22T12:34:56Z",
        }));
      }
      throw new Error("Solicitud ajena al piloto");
    };
    const failure = { accepted: 0, failed: 1 };
    const success = { accepted: 1, failed: 0 };
    const skipped = { accepted: 0, failed: 0 };
    jobs.push(job);
    assert.deepEqual(await synchronizeAll(db), { companies: 1, failed: 0, bankStatements: failure, bankCatalog: failure });
    recover = true;
    jobs.push(job);
    assert.deepEqual(await synchronizeAll(db), { companies: 1, failed: 0, bankStatements: success, bankCatalog: success });
    assert.deepEqual(errors, ["LC_BANK_RECEIPT", null]);
    link.conciliacion_2027 = false;
    paths.length = 0;
    assert.deepEqual(await synchronizeAll(db), { companies: 1, failed: 0, bankStatements: skipped, bankCatalog: skipped });
    assert.deepEqual(paths, ["/v1/status"]);
    assert.equal(calls.includes("lp_claim"), false);
  } finally {
    globalThis.fetch = fetch;
    Deno.env.get = get;
  }
});

Deno.test("el cron conserva el candado hasta terminar ambas ramas aunque una rechace enseguida", async () => {
  for (const failing of ["connections", "statements"]) {
    const error = new Error(failing);
    const delayed = Promise.withResolvers<{ data: null }>();
    const work = (branch: string) => branch === failing ? Promise.reject(error) : delayed.promise;
    const query = { select: () => query, in: () => query, order: () => work("connections") };
    const db = {
      from: () => query,
      rpc: (name: string) => name === "lp_bank_next" ? work("statements") : { data: null },
    } as unknown as SupabaseClient;
    let released = false;
    const result = synchronizeAll(db).finally(() => { released = true; });
    const checked = assert.rejects(result, (reason) => reason === error);
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(released, false);
    delayed.resolve({ data: null });
    await checked;
    assert.equal(released, true);
  }
});
