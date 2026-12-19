// @ts-nocheck — Deno runtime.
/**
 * R3 · P3 — notificar-respuesta-cotizacion: pruebas reales de HTTP handler
 * para dedupe por (cotización, estado), tope por usuario, fail-open cuando la
 * RPC de rate limit falla, y envío a operadores.
 */
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";

const SUPABASE_URL = "https://mock.supabase.test";
const COT_ID = "11111111-1111-4111-8111-111111111111";

async function loadHandler(): Promise<(req: Request) => Promise<Response>> {
  const originalServe = Deno.serve;
  let captured: ((req: Request) => Promise<Response>) | null = null;
  (Deno as { serve: unknown }).serve = (handler: (req: Request) => Promise<Response>) => {
    captured = handler;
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

const jsonRes = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });

async function withMockedRuntime(
  fetchHandler: (url: URL, init?: RequestInit) => Response | Promise<Response>,
  fn: (handler: (req: Request) => Promise<Response>) => Promise<void>,
) {
  const originalFetch = globalThis.fetch;
  const originalTimeout = globalThis.setTimeout;
  const originalInterval = globalThis.setInterval;
  const timeouts = new Set<ReturnType<typeof setTimeout>>();
  const intervals = new Set<ReturnType<typeof setInterval>>();

  globalThis.setTimeout = ((...args: Parameters<typeof setTimeout>) => {
    const id = originalTimeout(...args);
    timeouts.add(id);
    return id;
  }) as typeof setTimeout;
  globalThis.setInterval = ((...args: Parameters<typeof setInterval>) => {
    const id = originalInterval(...args);
    intervals.add(id);
    return id;
  }) as typeof setInterval;

  const envVars: Record<string, string | undefined> = {
    SUPABASE_URL,
    SUPABASE_ANON_KEY: "anon-key",
    SUPABASE_SERVICE_ROLE_KEY: "service-key",
    PUBLIC_SITE_URL: "https://librecarga.com",
    SENTRY_DSN: undefined,
  };
  const prevEnv = new Map<string, string | undefined>();
  for (const [k, v] of Object.entries(envVars)) {
    prevEnv.set(k, Deno.env.get(k));
    if (v === undefined) Deno.env.delete(k);
    else Deno.env.set(k, v);
  }

  globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    return await fetchHandler(url, init);
  };

  try {
    const handler = await loadHandler();
    await fn(handler);
  } finally {
    await new Promise((r) => originalTimeout(r, 0));
    for (const id of intervals) clearInterval(id);
    for (const id of timeouts) clearTimeout(id);
    globalThis.setTimeout = originalTimeout;
    globalThis.setInterval = originalInterval;
    globalThis.fetch = originalFetch;
    for (const [k, v] of prevEnv.entries()) {
      if (v === undefined) Deno.env.delete(k);
      else Deno.env.set(k, v);
    }
  }
}

Deno.test("notificar-respuesta-cotizacion: OPTIONS, GET 405, sin auth 401 y payload inválido 400", async () => {
  await withMockedRuntime((url) => {
    if (url.pathname === "/auth/v1/user") return jsonRes({ id: "u-portal" });
    throw new Error(`Unexpected fetch: ${url.href}`);
  }, async (handler) => {
    const opt = await handler(new Request("https://mock.invalid/", {
      method: "OPTIONS",
      headers: { Origin: "https://evil.example" },
    }));
    assertEquals(opt.status, 200);
    assertEquals(opt.headers.get("Access-Control-Allow-Origin"), "null");

    const get = await handler(new Request("https://mock.invalid/", { method: "GET" }));
    assertEquals(get.status, 405);

    const noAuth = await handler(new Request("https://mock.invalid/", { method: "POST" }));
    assertEquals(noAuth.status, 401);

    const badBody = await handler(new Request("https://mock.invalid/", {
      method: "POST",
      headers: { Authorization: "Bearer tok" },
      body: "not-json",
    }));
    assertEquals(badBody.status, 400);
  });
});

Deno.test("P3: dedupe por (cotización, estado) responde 200 deduplicated=true sin consultar cotizaciones", async () => {
  let cotizacionConsultada = false;
  const rlKeys: string[] = [];

  await withMockedRuntime((url, init) => {
    if (url.pathname === "/auth/v1/user") return jsonRes({ id: "u-portal" });
    if (url.pathname === "/rest/v1/rpc/get_operadores_para_cotizacion") {
      return jsonRes([{ user_id: "op-1", email: "op@org.com" }]);
    }
    if (url.pathname === "/rest/v1/rpc/check_ratelimit") {
      const body = JSON.parse(String(init?.body ?? "{}"));
      rlKeys.push(body.p_key);
      return jsonRes({ ok: false });
    }
    if (url.pathname === "/rest/v1/cotizaciones") {
      cotizacionConsultada = true;
      return jsonRes(null);
    }
    throw new Error(`Unexpected fetch: ${url.href}`);
  }, async (handler) => {
    const res = await handler(new Request("https://mock.invalid/", {
      method: "POST",
      headers: { Authorization: "Bearer tok" },
      body: JSON.stringify({ cotizacion_id: COT_ID, estado: "Aceptada" }),
    }));
    assertEquals(res.status, 200);
    assertEquals(await res.json(), { sent: 0, deduplicated: true });
    assertEquals(rlKeys, [`cotizacion-respuesta:${COT_ID}:Aceptada`]);
    assertEquals(cotizacionConsultada, false);
  });
});

Deno.test("P3: tope por usuario responde 429 sin consultar cotizaciones", async () => {
  let cotizacionConsultada = false;
  const rlKeys: string[] = [];

  await withMockedRuntime((url, init) => {
    if (url.pathname === "/auth/v1/user") return jsonRes({ id: "u-portal" });
    if (url.pathname === "/rest/v1/rpc/get_operadores_para_cotizacion") {
      return jsonRes([{ user_id: "op-1", email: "op@org.com" }]);
    }
    if (url.pathname === "/rest/v1/rpc/check_ratelimit") {
      const body = JSON.parse(String(init?.body ?? "{}"));
      rlKeys.push(body.p_key);
      return jsonRes({ ok: body.p_key !== "cotizacion-respuesta:user:u-portal" });
    }
    if (url.pathname === "/rest/v1/cotizaciones") {
      cotizacionConsultada = true;
      return jsonRes(null);
    }
    throw new Error(`Unexpected fetch: ${url.href}`);
  }, async (handler) => {
    const res = await handler(new Request("https://mock.invalid/", {
      method: "POST",
      headers: { Authorization: "Bearer tok" },
      body: JSON.stringify({ cotizacion_id: COT_ID, estado: "Rechazada" }),
    }));
    assertEquals(res.status, 429);
    assertEquals(rlKeys, [
      `cotizacion-respuesta:${COT_ID}:Rechazada`,
      "cotizacion-respuesta:user:u-portal",
    ]);
    assertEquals(cotizacionConsultada, false);
  });
});

Deno.test("P3: sin operadores autorizados no consume ventana de rate limit", async () => {
  let rateLimitConsultado = false;

  await withMockedRuntime((url) => {
    if (url.pathname === "/auth/v1/user") return jsonRes({ id: "u-ajeno" });
    if (url.pathname === "/rest/v1/rpc/get_operadores_para_cotizacion") return jsonRes([]);
    if (url.pathname === "/rest/v1/rpc/check_ratelimit") {
      rateLimitConsultado = true;
      return jsonRes({ ok: true });
    }
    throw new Error(`Unexpected fetch: ${url.href}`);
  }, async (handler) => {
    const res = await handler(new Request("https://mock.invalid/", {
      method: "POST",
      headers: { Authorization: "Bearer tok" },
      body: JSON.stringify({ cotizacion_id: COT_ID, estado: "Aceptada" }),
    }));
    assertEquals(res.status, 200);
    assertEquals(await res.json(), { sent: 0 });
    assertEquals(rateLimitConsultado, false);
  });
});

Deno.test("P3: fail-open cuando check_ratelimit falla continúa hacia cotizaciones", async () => {
  let cotizacionConsultada = false;

  await withMockedRuntime((url) => {
    if (url.pathname === "/auth/v1/user") return jsonRes({ id: "u-portal" });
    if (url.pathname === "/rest/v1/rpc/get_operadores_para_cotizacion") {
      return jsonRes([{ user_id: "op-1", email: "op@org.com" }]);
    }
    if (url.pathname === "/rest/v1/rpc/check_ratelimit") return jsonRes({ message: "rpc missing" }, 500);
    if (url.pathname === "/rest/v1/cotizaciones") {
      cotizacionConsultada = true;
      return jsonRes(null);
    }
    throw new Error(`Unexpected fetch: ${url.href}`);
  }, async (handler) => {
    const res = await handler(new Request("https://mock.invalid/", {
      method: "POST",
      headers: { Authorization: "Bearer tok" },
      body: JSON.stringify({ cotizacion_id: COT_ID, estado: "Aceptada" }),
    }));
    assertEquals(res.status, 404);
    assertEquals(cotizacionConsultada, true);
  });
});

Deno.test("auth 503 se propaga como HTTP 503 y no 500", async () => {
  await withMockedRuntime((url) => {
    if (url.pathname === "/auth/v1/user") return jsonRes({ message: "auth unavailable" }, 503);
    throw new Error(`Unexpected fetch: ${url.href}`);
  }, async (handler) => {
    const res = await handler(new Request("https://mock.invalid/", {
      method: "POST",
      headers: { Authorization: "Bearer tok" },
      body: JSON.stringify({ cotizacion_id: COT_ID, estado: "Aceptada" }),
    }));
    assertEquals(res.status, 503);
  });
});
