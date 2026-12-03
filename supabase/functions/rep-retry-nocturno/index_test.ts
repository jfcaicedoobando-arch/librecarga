// @ts-nocheck — Deno runtime.
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";

const SUPABASE_URL = "https://mock.supabase.test";
const CRON_SECRET = "cron-rep-secret";
const jsonRes = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });

async function loadHandler(): Promise<(req: Request) => Promise<Response>> {
  const originalServe = Deno.serve;
  let captured: ((req: Request) => Promise<Response>) | null = null;
  (Deno as { serve: unknown }).serve = (h: (req: Request) => Promise<Response>) => {
    captured = h;
    return {} as Deno.HttpServer<Deno.NetAddr>;
  };
  try {
    await import(`./index.ts?test=${crypto.randomUUID()}`);
  } finally {
    (Deno as { serve: unknown }).serve = originalServe;
  }
  if (!captured) throw new Error("No se capturó handler de Deno.serve");
  return captured;
}

async function withMockedRuntime(
  fetchHandler: (url: URL, init?: RequestInit) => Response | Promise<Response>,
  fn: (handler: (req: Request) => Promise<Response>) => Promise<void>,
) {
  const origFetch = globalThis.fetch;
  const origTimeout = globalThis.setTimeout;
  const origInterval = globalThis.setInterval;
  const timeouts = new Set<ReturnType<typeof setTimeout>>();
  const intervals = new Set<ReturnType<typeof setInterval>>();
  globalThis.setTimeout = ((...a: Parameters<typeof setTimeout>) => { const id = origTimeout(...a); timeouts.add(id); return id; }) as typeof setTimeout;
  globalThis.setInterval = ((...a: Parameters<typeof setInterval>) => { const id = origInterval(...a); intervals.add(id); return id; }) as typeof setInterval;

  const envVars: Record<string, string | undefined> = {
    SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY: "service-key", CRON_SECRET, SENTRY_DSN: undefined,
  };
  const prevEnv = new Map<string, string | undefined>();
  for (const [k, v] of Object.entries(envVars)) {
    prevEnv.set(k, Deno.env.get(k));
    if (v === undefined) Deno.env.delete(k); else Deno.env.set(k, v);
  }
  globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    return await fetchHandler(url, init);
  };
  try {
    await fn(await loadHandler());
  } finally {
    await new Promise((r) => origTimeout(r, 0));
    for (const id of intervals) clearInterval(id);
    for (const id of timeouts) clearTimeout(id);
    globalThis.setTimeout = origTimeout;
    globalThis.setInterval = origInterval;
    globalThis.fetch = origFetch;
    for (const [k, v] of prevEnv.entries()) {
      if (v === undefined) Deno.env.delete(k); else Deno.env.set(k, v);
    }
  }
}

const cronPost = (secret = CRON_SECRET) =>
  new Request("https://mock.invalid/", { method: "POST", headers: { "X-Cron-Secret": secret } });

const pagoRow = (pagoId: string, facturaId: string, numero: string, dias: number) => ({
  pago_id: pagoId, factura_id: facturaId, factura_serie: "A", factura_numero: numero,
  organization_id: "org-1", dias_restantes: dias, fecha_limite_rep: "2026-12-05",
  monto_aplicado_factura: 100, moneda: "MXN",
});

Deno.test("rep-retry-nocturno: OPTIONS responde 200 y sin X-Cron-Secret responde 401", async () => {
  await withMockedRuntime(() => { throw new Error("unexpected fetch"); }, async (handler) => {
    assertEquals((await handler(new Request("https://mock.invalid/", { method: "OPTIONS" }))).status, 200);
    const unauth = await handler(cronPost("invalid"));
    assertEquals(unauth.status, 401);
    assertEquals((await unauth.json()).error, "unauthorized");
  });
});

Deno.test("rep-retry-nocturno: lock ocupado omite corrida sin leer vista", async () => {
  await withMockedRuntime((url) => {
    if (url.pathname === "/rest/v1/rpc/cron_try_lock") return jsonRes(false);
    throw new Error(`Unexpected fetch: ${url.href}`);
  }, async (handler) => {
    const res = await handler(cronPost());
    assertEquals(res.status, 200);
    assertEquals(await res.json(), { ok: true, skipped: "locked" });
  });
});

Deno.test("rep-retry-nocturno: error al consultar v_pagos_rep_pendientes responde 500 y suelta lock", async () => {
  let lockReleased = false;
  await withMockedRuntime((url) => {
    if (url.pathname === "/rest/v1/rpc/cron_try_lock") return jsonRes(true);
    if (url.pathname === "/rest/v1/v_pagos_rep_pendientes") return jsonRes({ message: "view failed" }, 500);
    if (url.pathname === "/rest/v1/rpc/cron_unlock") { lockReleased = true; return jsonRes(null); }
    throw new Error(`Unexpected fetch: ${url.href}`);
  }, async (handler) => {
    const res = await handler(cronPost());
    assertEquals(res.status, 500);
    assertEquals((await res.json()).error, "query_failed");
    assertEquals(lockReleased, true);
  });
});

Deno.test("rep-retry-nocturno: sin pendientes responde 200 con alertas=0", async () => {
  let lockReleased = false;
  await withMockedRuntime((url) => {
    if (url.pathname === "/rest/v1/rpc/cron_try_lock") return jsonRes(true);
    if (url.pathname === "/rest/v1/v_pagos_rep_pendientes") return jsonRes([]);
    if (url.pathname === "/rest/v1/rpc/cron_unlock") { lockReleased = true; return jsonRes(null); }
    throw new Error(`Unexpected fetch: ${url.href}`);
  }, async (handler) => {
    const res = await handler(cronPost());
    assertEquals(res.status, 200);
    assertEquals(await res.json(), { ok: true, revisados: 0, alertas: 0 });
    assertEquals(lockReleased, true);
  });
});

Deno.test("rep-retry-nocturno: asigna severidades, deduplica abiertas y tolera 23505 fila a fila", async () => {
  const inserted: Record<string, unknown>[] = [];
  let lockReleased = false;
  await withMockedRuntime((url, init) => {
    const method = init?.method ?? "GET";
    if (url.pathname === "/rest/v1/rpc/cron_try_lock") return jsonRes(true);
    if (url.pathname === "/rest/v1/rpc/cron_unlock") { lockReleased = true; return jsonRes(null); }
    if (url.pathname === "/rest/v1/v_pagos_rep_pendientes") {
      return jsonRes([
        pagoRow("p-abierto", "f-0", "10", 2),
        pagoRow("p-crit", "f-1", "11", 1),
        pagoRow("p-dup", "f-2", "12", 4),
        pagoRow("p-info", "f-3", "13", 7),
      ]);
    }
    if (url.pathname === "/rest/v1/alertas_sistema" && method === "GET") return jsonRes([{ dedupe_key: "rep_pendiente:p-abierto" }]);
    if (url.pathname === "/rest/v1/alertas_sistema" && method === "POST") {
      const payload = JSON.parse(String(init?.body ?? "{}"));
      if (payload.dedupe_key === "rep_pendiente:p-dup") return jsonRes({ code: "23505", message: "duplicate key" }, 409);
      inserted.push(payload);
      return jsonRes([], 201);
    }
    throw new Error(`Unexpected fetch: ${method} ${url.href}`);
  }, async (handler) => {
    const res = await handler(cronPost());
    assertEquals(res.status, 200);
    assertEquals(await res.json(), { ok: true, revisados: 4, alertas: 2, omitidas_dedupe: 1 });
    assertEquals(inserted.length, 2);
    assertEquals(inserted[0].severity, "critical");
    assertEquals(inserted[0].dedupe_key, "rep_pendiente:p-crit");
    assertEquals(inserted[1].severity, "info");
    assertEquals(inserted[1].dedupe_key, "rep_pendiente:p-info");
    assertEquals(lockReleased, true);
  });
});

Deno.test("rep-retry-nocturno: error no-23505 en insert responde 500 reportando insertadas", async () => {
  await withMockedRuntime((url, init) => {
    const method = init?.method ?? "GET";
    if (url.pathname === "/rest/v1/rpc/cron_try_lock") return jsonRes(true);
    if (url.pathname === "/rest/v1/rpc/cron_unlock") return jsonRes(null);
    if (url.pathname === "/rest/v1/v_pagos_rep_pendientes") return jsonRes([pagoRow("p-err", "f-err", "1", 3)]);
    if (url.pathname === "/rest/v1/alertas_sistema" && method === "GET") return jsonRes([]);
    if (url.pathname === "/rest/v1/alertas_sistema" && method === "POST") return jsonRes({ code: "42501", message: "permission denied" }, 403);
    throw new Error(`Unexpected fetch: ${method} ${url.href}`);
  }, async (handler) => {
    const res = await handler(cronPost());
    assertEquals(res.status, 500);
    const body = await res.json();
    assertEquals(body.error, "insert_failed");
    assertEquals(body.insertadas, 0);
  });
});
