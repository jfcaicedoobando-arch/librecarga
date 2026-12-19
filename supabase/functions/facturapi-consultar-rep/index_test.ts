// @ts-nocheck — Deno runtime.
/**
 * Ola 14 · R5EF-02/R5EF-03 — Pruebas reales de lógica y handler HTTP para
 * `facturapi-consultar-rep`: `resolverPatchRep`, auth/rol, rate limit
 * fail-closed (503/429) antes de FacturApi y 502 genérico sin filtrar PAC.
 */
import { assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";

const SUPABASE_URL = "https://mock.supabase.test";
const ORG_ID = "11111111-1111-4111-8111-111111111111";
const PAGO_ID = "22222222-2222-4222-8222-222222222222";
const REP_ID = "rep_facturapi_123";
const jsonRes = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });

const CRED_ROW = [{
  ambiente: "sandbox", api_key_sandbox_secret_name: "FACTURAPI_KEY_TEST_SANDBOX",
  api_key_live_secret_name: null, api_key_sandbox_vault_id: null, api_key_live_vault_id: null, facturapi_org_id: "f_org_1",
}];

const basePagoRow = (overrides?: Record<string, unknown>) => ({
  id: PAGO_ID, organization_id: ORG_ID, factura_id: "fac-1", facturapi_rep_id: REP_ID,
  estado_rep: "Timbrado", rep_cancellation_status: "pending", ambiente: "sandbox", ...overrides,
});

const postPago = (body: Record<string, unknown> = { pago_id: PAGO_ID }) =>
  new Request("https://mock.invalid/", {
    method: "POST", headers: { Authorization: "Bearer tok" }, body: JSON.stringify(body),
  });

async function loadModule() {
  const originalServe = Deno.serve;
  let captured: ((req: Request) => Promise<Response>) | null = null;
  (Deno as { serve: unknown }).serve = (h: (req: Request) => Promise<Response>) => {
    captured = h;
    return {} as Deno.HttpServer<Deno.NetAddr>;
  };
  try {
    const mod = await import(`./index.ts?test=${crypto.randomUUID()}`);
    if (!captured) throw new Error("No se capturó handler de Deno.serve");
    return { handler: captured, resolverPatchRep: mod.resolverPatchRep };
  } finally {
    (Deno as { serve: unknown }).serve = originalServe;
  }
}

async function withMockedRuntime(
  fetchHandler: (url: URL, init?: RequestInit) => Response | Promise<Response>,
  fn: (ctx: Awaited<ReturnType<typeof loadModule>>) => Promise<void>,
) {
  const origFetch = globalThis.fetch;
  const origTimeout = globalThis.setTimeout;
  const origInterval = globalThis.setInterval;
  const timeouts = new Set<ReturnType<typeof setTimeout>>();
  const intervals = new Set<ReturnType<typeof setInterval>>();
  globalThis.setTimeout = ((...a: Parameters<typeof setTimeout>) => { const id = origTimeout(...a); timeouts.add(id); return id; }) as typeof setTimeout;
  globalThis.setInterval = ((...a: Parameters<typeof setInterval>) => { const id = origInterval(...a); intervals.add(id); return id; }) as typeof setInterval;

  const envVars: Record<string, string | undefined> = {
    SUPABASE_URL, SUPABASE_ANON_KEY: "anon-key", SUPABASE_SERVICE_ROLE_KEY: "service-key",
    FACTURAPI_KEY_TEST_SANDBOX: "sk_test_mock_key", SENTRY_DSN: undefined,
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
    await fn(await loadModule());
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

function makeRepFetch(opts: {
  role?: string;
  pago?: Record<string, unknown>;
  rl?: (init?: RequestInit) => Response;
  facturapi?: (url: URL, init?: RequestInit) => Response;
  onUpdate?: () => void;
  onBitacora?: () => void;
}) {
  const routes: Record<string, (init?: RequestInit) => Response> = {
    "GET /auth/v1/user": () => jsonRes({ id: "user-1", email: "c@test.com" }),
    "GET /rest/v1/user_roles": () => jsonRes([]),
    "GET /rest/v1/organization_members": () => jsonRes([{ role: opts.role ?? "contador" }]),
    "GET /rest/v1/pagos_factura": () => jsonRes([basePagoRow(opts.pago)]),
    "PATCH /rest/v1/pagos_factura": () => { opts.onUpdate?.(); return jsonRes([{ id: PAGO_ID }]); },
    "POST /rest/v1/rpc/check_ratelimit": (init) => opts.rl ? opts.rl(init) : jsonRes({ ok: true }),
    "GET /rest/v1/facturapi_credenciales": () => jsonRes(CRED_ROW),
    "POST /rest/v1/bitacora_actividad": () => { opts.onBitacora?.(); return jsonRes([], 201); },
  };
  return (url: URL, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    if (url.hostname === "www.facturapi.io" && opts.facturapi) return opts.facturapi(url, init);
    const handler = routes[`${method} ${url.pathname}`];
    if (handler) return handler(init);
    throw new Error(`Unexpected fetch: ${method} ${url.href}`);
  };
}

Deno.test("resolverPatchRep: clasifica accepted, rejected, expired, transition y no_change", async () => {
  await withMockedRuntime(() => { throw new Error("unexpected fetch"); }, async ({ resolverPatchRep }) => {
    const now = "2026-12-03T00:00:00.000Z";
    assertEquals(resolverPatchRep({ status: "canceled", cancellation_status: "accepted" }, { rep_cancellation_status: "pending" }, now), {
      outcome: "accepted", patch: { estado_rep: "Cancelado", rep_cancellation_status: "accepted", rep_cancelado_en: now },
    });
    assertEquals(resolverPatchRep({ status: "valid", cancellation_status: "pending" }, { rep_cancellation_status: "pending" }, now), { outcome: "no_change", patch: {} });
    assertEquals(resolverPatchRep({ status: "valid", cancellation_status: "rejected" }, { rep_cancellation_status: "pending" }, now), { outcome: "rejected", patch: { rep_cancellation_status: "rejected" } });
    assertEquals(resolverPatchRep({ status: "valid", cancellation_status: "expired" }, { rep_cancellation_status: "pending" }, now), { outcome: "expired", patch: { rep_cancellation_status: "expired" } });
    assertEquals(resolverPatchRep({ status: "valid", cancellation_status: "disputed" }, { rep_cancellation_status: "pending" }, now), { outcome: "transition", patch: { rep_cancellation_status: "disputed" } });
  });
});

Deno.test("facturapi-consultar-rep: OPTIONS, GET 405, sin auth 401 y sin pago_id 400", async () => {
  await withMockedRuntime(makeRepFetch({}), async ({ handler }) => {
    const opt = await handler(new Request("https://mock.invalid/", { method: "OPTIONS", headers: { Origin: "https://evil.example" } }));
    assertEquals(opt.status, 200);
    assertEquals(opt.headers.get("Access-Control-Allow-Origin"), "null");
    assertEquals((await handler(new Request("https://mock.invalid/", { method: "GET" }))).status, 405);
    assertEquals((await handler(new Request("https://mock.invalid/", { method: "POST" }))).status, 401);
    const noPago = await handler(postPago({}));
    assertEquals(noPago.status, 400);
    assertEquals((await noPago.json()).error, "pago_id_required");
  });
});

Deno.test("facturapi-consultar-rep: pago sin REP timbrado responde 409 y rol ajeno responde 403", async () => {
  await withMockedRuntime(makeRepFetch({ pago: { facturapi_rep_id: "PENDING:abc" } }), async ({ handler }) => {
    const pending = await handler(postPago());
    assertEquals(pending.status, 409);
    assertEquals((await pending.json()).error, "rep_no_timbrado");
  });
  await withMockedRuntime(makeRepFetch({ role: "vendedor" }), async ({ handler }) => {
    const forbidden = await handler(postPago());
    assertEquals(forbidden.status, 403);
    assertEquals((await forbidden.json()).error, "forbidden");
  });
});

Deno.test("R5EF-02: check_ratelimit error falla cerrado 503 y ok=false responde 429 sin tocar FacturApi", async () => {
  let rlMode: "error" | "limited" = "error";
  let facturapiCalled = false;
  let capturedRlBody: Record<string, unknown> | null = null;
  await withMockedRuntime(makeRepFetch({
    rl: (init) => {
      capturedRlBody = JSON.parse(String(init?.body ?? "{}"));
      return rlMode === "error" ? jsonRes({ message: "rpc unavailable" }, 500) : jsonRes({ ok: false, retry_after: 45 });
    },
    facturapi: () => { facturapiCalled = true; return jsonRes({}); },
  }), async ({ handler }) => {
    const r503 = await handler(postPago());
    assertEquals(r503.status, 503);
    assertEquals((await r503.json()).error, "rate_limit_unavailable");
    assertEquals(capturedRlBody, { p_key: `facturapi-consultar-rep:${ORG_ID}`, p_window_seconds: 60, p_max: 10 });
    assertEquals(facturapiCalled, false);

    rlMode = "limited";
    const r429 = await handler(postPago());
    assertEquals(r429.status, 429);
    const body429 = await r429.json();
    assertEquals(body429.error, "rate_limited");
    assertStringIncludes(body429.message, "Demasiadas consultas de estatus seguidas");
    assertEquals(facturapiCalled, false);
  });
});

Deno.test("R5EF-03: fallo en FacturApi devuelve 502 genérico sin filtrar detalle crudo del PAC", async () => {
  await withMockedRuntime(makeRepFetch({
    facturapi: () => jsonRes({ message: "INTERNAL_PAC_STACKTRACE_SECRET" }, 500),
  }), async ({ handler }) => {
    const res = await handler(postPago());
    assertEquals(res.status, 502);
    const body = await res.json();
    assertEquals(body.error, "facturapi_error");
    assertStringIncludes(body.message, "LC_FACTURAPI_NO_DISPONIBLE:");
    assertEquals(body.message.includes("INTERNAL_PAC_STACKTRACE_SECRET"), false);
  });
});

Deno.test("facturapi-consultar-rep: reconcilia cancelación aceptada y registra bitácora", async () => {
  let pagoActualizado = false;
  let bitacoraInsertada = false;
  await withMockedRuntime(makeRepFetch({
    facturapi: () => jsonRes({ id: REP_ID, status: "canceled", cancellation_status: "accepted" }),
    onUpdate: () => { pagoActualizado = true; },
    onBitacora: () => { bitacoraInsertada = true; },
  }), async ({ handler }) => {
    const res = await handler(postPago());
    assertEquals(res.status, 200);
    const body = await res.json();
    assertEquals(body.ok, true);
    assertEquals(body.actualizado, true);
    assertEquals(body.outcome, "accepted");
    assertEquals(pagoActualizado, true);
    assertEquals(bitacoraInsertada, true);
  });
});

Deno.test("facturapi-consultar-rep: usa updateStatus en pending/verifying con fallback a retrieve", async () => {
  const calls: string[] = [];
  await withMockedRuntime(makeRepFetch({
    pago: { rep_cancellation_status: "verifying" },
    facturapi: (url, init) => {
      const method = (init?.method ?? "GET").toUpperCase();
      calls.push(`${method} ${url.pathname}`);
      if (method === "PUT" && url.pathname.endsWith("/status")) {
        return jsonRes({ message: "unavailable" }, 500);
      }
      return jsonRes({ id: REP_ID, status: "valid", cancellation_status: "verifying" });
    },
  }), async ({ handler }) => {
    const res = await handler(postPago());
    assertEquals(res.status, 200);
    assertEquals(calls, [
      `PUT /v2/invoices/${REP_ID}/status`,
      `GET /v2/invoices/${REP_ID}`,
    ]);
  });
});

Deno.test("facturapi-consultar-rep: estado none consulta retrieve directo sin updateStatus", async () => {
  const calls: string[] = [];
  await withMockedRuntime(makeRepFetch({
    pago: { rep_cancellation_status: "none" },
    facturapi: (url, init) => {
      const method = (init?.method ?? "GET").toUpperCase();
      calls.push(`${method} ${url.pathname}`);
      return jsonRes({ id: REP_ID, status: "valid", cancellation_status: "none" });
    },
  }), async ({ handler }) => {
    const res = await handler(postPago());
    assertEquals(res.status, 200);
    assertEquals(calls, [`GET /v2/invoices/${REP_ID}`]);
  });
});
