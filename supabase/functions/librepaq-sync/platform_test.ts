import { strict as assert } from "node:assert";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.119.2";
import { platformRequest } from "./platform.ts";
import { synchronize } from "./delivery.ts";
import { type Link } from "./client.ts";

const org = "aaa00000-0000-4000-8000-000000000001";
const actor = "aaa00000-0000-4000-8000-000000000002";
const requestId = "aaa00000-0000-4000-8000-000000000003";
const body = { action: "adminRetry", org, requestId, revision: 1, reason: "Interrupción de red" };

function platform(admin: boolean, fail?: string) {
  const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
  const query = {
    select: () => query,
    eq: () => query,
    maybeSingle: () => ({ data: admin ? { role: "super_admin" } : null }),
  };
  const db = {
    from: () => query,
    rpc(name: string, args: Record<string, unknown>) {
      calls.push({ name, args });
      return fail ? { error: { message: fail } } : { data: { ok: true, retried: 1 } };
    },
  } as unknown as SupabaseClient;
  return { db, calls };
}

Deno.test("el panel usa exclusivamente el actor autenticado y respuestas agregadas", async () => {
  const { db, calls } = platform(true);
  const spoofed = { ...body, actor: "otra-persona", event_id: "otro-evento" };
  assert.equal((await platformRequest(db, actor, spoofed)).retried, 1);
  assert.deepEqual(calls[0], {
    name: "lp_admin_action",
    args: {
      p_actor: actor,
      p_org: org,
      p_request: requestId,
      p_revision: 1,
      p_reason: body.reason,
      p_action: "adminRetry",
    },
  });
  await platformRequest(db, actor, { action: "adminList", page: 1, search: " ABC ", filter: "error" });
  assert.deepEqual(calls[1], {
    name: "lp_admin_read",
    args: { p_actor: actor, p_org: null, p_filter: "error", p_page: 1, p_search: "ABC" },
  });
});

Deno.test("se rechazan los usuarios de empresa y las órdenes obsoletas o no autorizadas", async () => {
  const normal = platform(false);
  for (const action of ["adminList", "adminDetail", "adminSuspend", "adminResume", "adminRetry", "adminDiagnose"]) {
    await assert.rejects(platformRequest(normal.db, actor, { ...body, action }), { status: 403 });
  }
  const admin = platform(true);
  for (const changes of [
    { org: "" }, { reason: "    " }, { reason: "x".repeat(241) }, { action: "adminApprove" },
    { revision: 0 }, { requestId: "" }, { action: "adminList", page: -1 }, { action: "adminList", filter: "X" },
  ]) await assert.rejects(platformRequest(admin.db, actor, { ...body, ...changes }), { status: 400 });
  assert.equal(admin.calls.length + normal.calls.length, 0);
  await assert.rejects(platformRequest(platform(true, "LP_CONFLICT").db, actor, body), { status: 409 });
});

function simulation(claim?: unknown) {
  const link: Link = {
    org,
    company: "demo",
    revision: 1,
    state: "active",
    modified_at: "2026-12-01",
    cutoff: "2026-01-01",
    rfc: "BNO020202BB2",
    credential: "private-demo",
    cursor_seq: 0,
    suspended: false,
    remote_suspended: false,
  };
  const calls: string[] = [];
  const writes: Record<string, unknown>[] = [];
  const db = {
    rpc(name: string) {
      calls.push(name);
      if (name === "lp_claim" && claim) return { data: [claim] };
      assert.ok(["lp_technical_counts", "lp_refresh_alerts"].includes(name));
      return { data: { queued: 4, failed: 1 } };
    },
    from(name: string) {
      const query = {
        update(change: Partial<Link>) {
          if (name === "lp_outbox") writes.push(change);
          else Object.assign(link, change);
          return query;
        },
        select: () => query,
        eq: () => query,
        maybeSingle: () => ({ data: name === "configuracion" ? { valor: link.rfc } : { ...link } }),
      };
      return query;
    },
  } as unknown as SupabaseClient;
  return { db, link, calls, writes };
}

Deno.test("si se suspende un envío en curso conserva el intento y no marca una sincronización exitosa", async () => {
  const fetch = globalThis.fetch;
  const env = Deno.env.get;
  try {
    Deno.env.get = () => "https://bridge.example.test";
    const { db, link, writes } = simulation({
      id: requestId, kind: "receipt", source: "demo", version: 9, attempts: 8, payload: { state: "active" },
    });
    globalThis.fetch = async (url) => {
      const path = new URL(String(url)).pathname;
      if (path === "/v1/status") return Response.json({ suspended: false, pending: 2, blocked: 1, rejected: 0 });
      if (path === "/v1/changes") return Response.json([]);
      assert.equal(path, "/v1/events");
      return Response.json({ error: "LC_SUSPENDED" }, { status: 409 });
    };
    await assert.rejects(synchronize(db, link), { status: 409 });
    assert.equal(link.last_success_at, undefined);
    assert.equal(link.remote_suspended, true);
    assert.equal(writes.at(-1)?.attempts, 7);
    assert.equal(writes.at(-1)?.status, "retry");
    assert.equal(writes.at(-1)?.reason, "LC_SUSPENDED");
  } finally {
    globalThis.fetch = fetch;
    Deno.env.get = env;
  }
});

Deno.test("la pausa y las suspensiones admiten diagnóstico y nunca reclaman entregas", async () => {
  const fetch = globalThis.fetch;
  const env = Deno.env.get;
  try {
    Deno.env.get = () => "https://bridge.example.test";
    for (const state of ["paused", "suspended", "remote"]) {
      const { db, link, calls } = simulation();
      if (state === "paused") link.state = "paused";
      if (state === "suspended") link.suspended = true;
      globalThis.fetch = async (url, init) => {
        assert.equal(String(url), "https://bridge.example.test/v1/status");
        assert.deepEqual(JSON.parse(String(init?.body)), {
          org,
          paused: state === "paused",
          suspended: state === "suspended",
          queued: 4,
          failed: 1,
          lastSuccessAt: null,
        });
        return Response.json({ suspended: state === "remote", pending: 2, blocked: 1, rejected: 0 });
      };
      assert.deepEqual(await synchronize(db, link, true), { delivered: 0, failed: 0 });
      assert.deepEqual(calls, ["lp_technical_counts"]);
      assert.equal(link.remote_suspended, state === "remote");
      await assert.rejects(synchronize(db, link), { status: 409 });
    }
  } finally {
    globalThis.fetch = fetch;
    Deno.env.get = env;
  }
});

Deno.test("un estado incompleto no autoriza envíos y la revocación en pausa invalida la credencial", async () => {
  const fetch = globalThis.fetch;
  const env = Deno.env.get;
  try {
    Deno.env.get = () => "https://bridge.example.test";
    const { db, link } = simulation();
    globalThis.fetch = async () => Response.json({ suspended: false });
    await assert.rejects(synchronize(db, link, true), { message: "LC_STATUS_INVALID" });
    link.state = "paused";
    globalThis.fetch = async () => Response.json({ error: "LC_NOT_CONNECTED" }, { status: 403 });
    await assert.rejects(synchronize(db, link, true), { status: 409 });
    assert.equal(link.state, "revoked");
    assert.equal(link.credential, null);
  } finally {
    globalThis.fetch = fetch;
    Deno.env.get = env;
  }
});
