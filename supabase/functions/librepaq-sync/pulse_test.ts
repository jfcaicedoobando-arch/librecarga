import { strict as assert } from "node:assert";
import { createHash } from "node:crypto";
import { type Link, type SupabaseClient } from "./client.ts";
import { bankPulse } from "./pulse.ts";

const org = "c0000000-0000-4000-8000-000000000001";
const id = "c0000000-0000-4000-8000-000000000002";
const other = "c0000000-0000-4000-8000-000000000003";
const nonce = "a19b".repeat(16);
const hash = (value: string) => createHash("sha256").update(value, "utf8").digest("hex");
const json = (body: unknown, status = 200) => Response.json(body, { status });

function simulation() {
  const link: Link = {
    org, company: "demo", state: "paused", credential: "local", rfc: "AAA010101AAA", cutoff: "2026-01-01",
    revision: 1, modified_at: "", suspended: false, remote_suspended: false, conciliacion_2027: true, cursor_seq: 0,
  };
  const cfg = {
    grant: { org, ids: [id] } as unknown, lock: true, lockError: false, rpcError: false, revoked: false,
    suspended: false, change: {} as Partial<Link>, after: {} as Partial<Link>, fail: false, failId: "", deliver: false,
    duringCheck: {} as Partial<Link>, jobOrg: org, jobId: "",
  };
  const log = {
    calls: [] as string[], paths: [] as string[], params: [] as unknown[], alerts: [] as unknown[],
    ids: [] as unknown[], tables: [] as string[], orgs: [] as unknown[], updates: [] as Record<string, unknown>[],
    reservations: [] as unknown[], messages: [] as string[],
  };
  const sent = new Set<string>();
  function next(target: string) {
    log.ids.push(target);
    if (!cfg.deliver || sent.has(target)) return null;
    sent.add(target);
    return {
      statement: { org: cfg.jobOrg, id: cfg.jobId || target, from: "2026-10-01", status: "review", version: 2, support: "demo", lines: [] },
      lease: "test", company: link.company, rfc: link.rfc, binding: hash(link.credential),
    };
  }
  function rpc(name: string, p: Record<string, string>) {
    log.calls.push(name);
    switch (name) {
      case "lp_consume_bank_pulse": {
        log.params.push(p);
        if (cfg.rpcError) return { error: { message: "fallo privado" } };
        if (p.p_digest !== hash(nonce)) return { data: null };
        const data = cfg.grant;
        cfg.grant = null;
        return { data };
      }
      case "cron_try_lock":
        log.reservations.push(p);
        if (cfg.lockError) throw new Error("bloqueo privado");
        return { data: cfg.lock };
      case "cron_unlock":
        log.reservations.push(p);
        return { data: true };
      case "lp_technical_counts":
        log.orgs.push(p.p_org);
        return { data: { queued: 92, failed: 0 } };
      case "lp_refresh_alerts":
        log.alerts.push(p.p_org);
        return { data: true };
      case "lp_bank_next":
        return { data: next(p.p_id) };
      case "lp_bank_ack":
        Object.assign(link, cfg.after);
        return { data: true };
      default:
        throw new Error("RPC inesperada");
    }
  }
  const db = {
    rpc,
    from(table: string) {
      log.tables.push(table);
      let values: Record<string, unknown> | undefined;
      const query = {
        update: (v: Record<string, unknown>) => {
          log.updates.push(v);
          values = v;
          return query;
        },
        select: () => query,
        eq: (key: string, value: unknown) => {
          if (["org", "organization_id"].includes(key)) log.orgs.push(value);
          return query;
        },
        single: () => ({ data: { ...link } }),
        maybeSingle: () => {
          if (table === "configuracion") return { data: { valor: link.rfc } };
          if (values?.last_contact_at) Object.assign(link, cfg.change);
          return { data: { ...link, ...values } };
        },
      };
      return query;
    },
  } as unknown as SupabaseClient;

  async function run(secret = nonce) {
    const headers = new Headers({ "X-Cron-Secret": secret });
    const previous = globalThis.fetch, get = Deno.env.get;
    try {
      Deno.env.get = (k) => k === "LIBREPAQ_URL" ? "https://bridge.example.test" : undefined;
      globalThis.fetch = (url, init) => {
        const path = new URL(String(url)).pathname;
        log.paths.push(path);
        if (path === "/v1/status") {
          if (cfg.revoked) return Promise.resolve(Response.json({ error: "LC_NOT_CONNECTED" }, { status: 403 }));
          return Promise.resolve(Response.json({ suspended: cfg.suspended, pending: 0, blocked: 0, rejected: 0 }));
        }
        if (path === "/v1/document-capabilities") {
          const reply = Response.json({ ...link, bankStatements: 1, bankDocuments: 1 });
          Object.assign(link, cfg.duringCheck);
          return Promise.resolve(reply);
        }
        if (path === "/v1/bank-statements") {
          const statement = JSON.parse(String(init?.body));
          log.messages.push(statement.org);
          if (cfg.fail || cfg.failId === statement.id) return Promise.resolve(Response.json({ error: "LC_DENIED" }, { status: 403 }));
          return Promise.resolve(Response.json({ ...statement, receivedAt: "2026-12-10T12:00:00Z" }));
        }
        throw new Error("Destino no autorizado");
      };
      const response = await bankPulse(headers, () => db, json);
      const result = await response.json();
      if (!response.ok) assert.deepEqual(result, { ok: false });
      return response.status;
    } finally {
      Deno.env.get = get;
      globalThis.fetch = previous;
    }
  }
  return { cfg, log, link, run };
}

Deno.test("El pulso exige cabecera propia, hex minúsculo y valor de un solo uso antes del mutex", async () => {
  const { log, run } = simulation();
  let clients = 0;
  const absent = await bankPulse(new Headers(), () => { clients++; throw new Error(); }, json);
  assert.equal(absent.status, 401);
  assert.equal(clients, 0);
  for (const bad of ["", nonce.toUpperCase(), nonce.slice(1), nonce + "0", "z".repeat(64), nonce + "," + nonce]) {
    assert.equal(await run(bad), 401);
  }
  assert.deepEqual(log.calls, []);
  assert.equal(await run("b".repeat(64)), 401);
  assert.equal(await run(), 200);
  assert.equal(await run(), 401);
  assert.deepEqual(log.params, ["b".repeat(64), nonce, nonce].map((v) => ({ p_digest: hash(v) })));
  assert.deepEqual(log.reservations, [
    { p_key: "librepaq-sync", p_ttl_seconds: 3600, p_owner: "edge" }, { p_key: "librepaq-sync" },
  ]);
  assert.equal(JSON.stringify(log).includes(nonce), false);
});

Deno.test("Una concesión incompleta, ambigua o excesiva nunca toca el vínculo", async () => {
  for (const grant of [null, {}, { ids: [], org: "" }, { org, ids: null }, { org, ids: [null] },
    { org, ids: [""] }, { org, ids: [id, id] }, { org, ids: Array.from({ length: 5 }, () => crypto.randomUUID()) }]) {
    const { cfg, run, log } = simulation();
    cfg.grant = grant;
    assert.equal(await run(), 401);
    assert.deepEqual(log.calls, ["lp_consume_bank_pulse"]);
    assert.deepEqual(log.tables, []);
  }
});

Deno.test("Sin permiso para consumir o tomar el mutex se falla cerrado y no se libera el lock ajeno", async () => {
  for (const change of [{ rpcError: true }, { lock: false }, { lockError: true }]) {
    const { cfg, run, log } = simulation();
    Object.assign(cfg, change);
    assert.equal(await run(), cfg.lock ? 503 : 200);
    assert.equal(log.calls.includes("cron_unlock"), false);
    assert.deepEqual(log.tables, []);
  }
});

Deno.test("Sólo procesa IDs explícitos de la empresa en pausa, aun si hay asientos pendientes", async () => {
  for (const ids of [[], [id, other, crypto.randomUUID(), crypto.randomUUID()]]) {
    const { cfg, log, run } = simulation();
    cfg.grant = { org, ids };
    cfg.deliver = true;
    assert.equal(await run(), 200);
    assert.deepEqual(log.ids, ids.flatMap((x) => [x, x]));
    assert.deepEqual(log.alerts, [org]);
    assert.ok(log.orgs.length && log.orgs.every((o) => o === org));
    assert.deepEqual(log.messages, ids.map(() => org));
    assert.ok(log.tables.every((t) => ["lp_connections", "configuracion"].includes(t)));
    assert.ok(log.updates.every((v) => !("state" in v) && !("credential" in v)));
    assert.equal(log.calls.at(-1), "cron_unlock");
  }
});

Deno.test("Permisos de piloto, empresa y estado se comprueban antes y después del latido", async () => {
  for (const change of [{ org: other }, { suspended: true }, { state: "active" }, { state: "revoked" },
    { state: "connecting" }, { conciliacion_2027: false }, { company: null }, { credential: "" }]) {
    for (const inicial of [true, false]) {
      const { cfg, link, run, log } = simulation();
      Object.assign(inicial ? link : cfg.change, change);
      assert.equal(await run(), 409);
      assert.deepEqual(log.paths, inicial ? [] : ["/v1/status"]);
      assert.deepEqual(log.ids, []);
      assert.equal(log.calls.at(-1), "cron_unlock");
    }
  }
});

Deno.test("Rechazo o suspensión de LibrePaq detiene el pulso sin desvincular ni reanudar", async () => {
  for (const revoked of [true, false]) {
    const { cfg, log, run } = simulation();
    cfg.revoked = revoked;
    cfg.suspended = !revoked;
    assert.equal(await run(), revoked ? 503 : 409);
    assert.deepEqual(log.paths, ["/v1/status"]);
    assert.ok(log.updates.every((v) => !("state" in v) && !("credential" in v)));
    assert.deepEqual(log.alerts, [org]);
    assert.equal(log.calls.at(-1), "cron_unlock");
  }
});

Deno.test("Un fallo de documento conserva su error y permite entregar los otros tres", async () => {
  const { cfg, log, run } = simulation();
  const ids = [id, other, id.slice(0, -1) + "4", id.slice(0, -1) + "5"];
  cfg.grant = { org, ids };
  cfg.deliver = true;
  cfg.failId = other;
  assert.equal(await run(), 502);
  assert.deepEqual(log.ids, [id, id, other, ids[2], ids[2], ids[3], ids[3]]);
  assert.equal(log.messages.length, 4);
  assert.equal(log.calls.filter((n) => n === "lp_bank_ack").length, 4);
  assert.deepEqual(log.alerts, [org]);
});

Deno.test("Cambiar la revisión interrumpe el lote incluso tras el fallo de un PDF", async () => {
  for (const fail of [false, true]) {
    const { cfg, log, run } = simulation();
    cfg.grant = { org, ids: [id, other] };
    cfg.deliver = true;
    cfg.fail = fail;
    cfg.after = { revision: 2 };
    assert.equal(await run(), 409);
    assert.equal(log.ids.includes(other), false);
    assert.deepEqual(log.alerts, [org]);
    assert.equal(log.calls.at(-1), "cron_unlock");
  }
});

Deno.test("Se rechaza una reserva ajena o un cambio de pausa durante la consulta del receptor", async () => {
  for (const change of [{ jobOrg: other }, { jobId: other }, { duringCheck: { state: "active" } },
    { duringCheck: { remote_suspended: true } }, { duringCheck: { revision: 2 } }]) {
    const { cfg, log, run } = simulation();
    Object.assign(cfg, change, { deliver: true });
    assert.equal(await run(), "duringCheck" in change ? 502 : 503);
    assert.deepEqual(log.messages, []);
    assert.equal(log.calls.includes("lp_bank_ack"), "duringCheck" in change);
    assert.deepEqual(log.alerts, [org]);
    assert.equal(log.calls.at(-1), "cron_unlock");
  }
});
