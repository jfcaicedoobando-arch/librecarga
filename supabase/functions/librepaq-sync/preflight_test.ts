import { strict as assert } from "node:assert";
import { type SupabaseClient } from "./client.ts";
import { checkStatementDestination } from "./preflight.ts";

const org = "a0000000-0000-4000-8000-000000000001";
const cuenta = "a0000000-0000-4000-8000-000000000002";
const desde = "2026-10-01", hasta = "2026-10-31";
const selection = { cuenta, desde, hasta };
const accepted = { ready: true, documentOnly: true, company: "demo", org, bankId: cuenta, from: desde, to: hasta, currency: "MXN" };
function setup() {
  const link = { company: "demo", credential: "demo", org, cutoff: "2026-01-01", rfc: "AAA010101AAA",
    state: "paused", revision: 1, conciliacion_2027: true, suspended: false, remote_suspended: false };
  const account = { id: cuenta, organization_id: org, banco: "BBVA", numero_cuenta: "1234567890", moneda: "MXN" };
  const control = { permitted: true, rows: [] as unknown[], link };
  const db = {
    from(table: string) {
      const filter = {
        select: () => filter, eq: () => filter, is: () => filter,
        maybeSingle: () => ({ data: table === "lp_connections" ? { ...link } :
          table === "configuracion" ? { valor: "AAA010101AAA" } : account }),
      };
      return filter;
    },
    rpc: (action: string, input: unknown) => {
      assert.equal(action, "banco_estado_pdf");
      assert.deepEqual(input, { p_accion: "listar", p_cuenta: cuenta, p_datos: { desde, hasta } });
      return { data: control.rows, error: !control.permitted };
    },
  } as unknown as SupabaseClient;
  return { control, run: (args = selection) => checkStatementDestination(db, db, args) };
}

Deno.test("Bloquea fecha inválida, acceso ajeno, solape y suspensión antes de contactar al despacho", async () => {
  const { control, run } = setup();
  await assert.rejects(run({ ...selection, hasta: "2026-11-31" }), /LC_PDF_PERIODO/);
  control.permitted = false;
  await assert.rejects(run(), /LC_BANCO_PERMISO/);
  control.permitted = true;
  control.rows.push({ status: "received" });
  assert.deepEqual(await run(), { ready: false, code: "overlap" });
  control.rows = [{ status: "withdrawn" }];
  control.link.remote_suspended = true;
  assert.deepEqual(await run(), { ready: false, code: "link" });
});

Deno.test("Sólo acepta el acuse del destino exacto y la consulta no transmite PDF ni cuenta completa", async () => {
  const { run } = setup();
  const get = Deno.env.get, fetch = globalThis.fetch;
  const calls: unknown[] = [];
  let response = Response.json(accepted);
  try {
    Deno.env.get = (name) => name === "LIBREPAQ_URL" ? "https://bridge.example.test" : undefined;
    globalThis.fetch = (url, options) => {
      assert.equal(new Headers(options?.headers).get("x-lc-bank-mode"), "document");
      calls.push([String(url), JSON.parse(String(options?.body))]);
      return Promise.resolve(response);
    };
    assert.deepEqual(await run(), { ...selection, ready: true, documentOnly: true });
    assert.deepEqual(calls, [["https://bridge.example.test/v1/bank-preflight",
      { org, bank: "BBVA", bankId: cuenta, last4: "7890", currency: "MXN", from: desde, to: hasta }]]);
    for (const documentOnly of [undefined, false, "true", 1]) {
      response = Response.json({ ...accepted, documentOnly });
      assert.deepEqual(await run(), { ready: false, code: "upgrade" });
    }
    for (const other of [{ company: "wrong" }, { org: cuenta }, { currency: "USD" }, { from: hasta },
      { to: desde }, { bankId: org }]) {
      response = Response.json({ ...accepted, ...other });
      assert.deepEqual(await run(), { ready: false, code: "link" });
    }
    for (const [error, code] of [["LC_BANK_CATALOG", "account"], ["LC_BANK_OVERLAP", "overlap"],
      ["LC_BANK_LOCKED", "locked"], ["LC_NOT_CONNECTED", "link"]]) {
      response = Response.json({ error }, { status: 409 });
      assert.deepEqual(await run(), { ready: false, code });
    }
  } finally {
    Deno.env.get = get;
    globalThis.fetch = fetch;
  }
});

Deno.test("Descarta el destino documental si la credencial, la revisión o la pausa cambian durante la consulta", async () => {
  const get = Deno.env.get, fetch = globalThis.fetch;
  try {
    Deno.env.get = () => "https://bridge.example.test";
    for (const change of [{ credential: "rotada" }, { revision: 2 }, { cutoff: "2026-09-01" },
      { state: "revoked" }, { suspended: true }, { remote_suspended: true }, { conciliacion_2027: false }]) {
      const { control, run } = setup();
      globalThis.fetch = () => {
        Object.assign(control.link, change);
        return Promise.resolve(Response.json(accepted));
      };
      assert.deepEqual(await run(), { ready: false, code: "link" });
    }
  } finally {
    Deno.env.get = get;
    globalThis.fetch = fetch;
  }
});
