// @ts-nocheck — Deno runtime.
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";

const SUPABASE_URL = "https://mock.supabase.test";
const ORG_ID = "11111111-1111-4111-8111-111111111111";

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

const SOAP_VIGENTE = `<s:Envelope><s:Body><ConsultaResponse><ConsultaResult>
  <a:CodigoEstatus>S - Comprobante obtenido satisfactoriamente.</a:CodigoEstatus>
  <a:Estado>Vigente</a:Estado>
  <a:EstatusCancelacion></a:EstatusCancelacion>
  <a:EsCancelable>Cancelable con aceptación</a:EsCancelable>
</ConsultaResult></ConsultaResponse></s:Body></s:Envelope>`;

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

Deno.test("verificar-sat-lote: OPTIONS preflight responde strict CORS", async () => {
  await withMockedRuntime(() => { throw new Error("unexpected fetch"); }, async (handler) => {
    const res = await handler(new Request("https://mock.invalid/", {
      method: "OPTIONS",
      headers: { Origin: "https://evil.example" },
    }));
    assertEquals(res.status, 200);
    assertEquals(res.headers.get("Access-Control-Allow-Origin"), "null");
  });
});

Deno.test("verificar-sat-lote: método GET responde 405", async () => {
  await withMockedRuntime(() => { throw new Error("unexpected fetch"); }, async (handler) => {
    const res = await handler(new Request("https://mock.invalid/", { method: "GET" }));
    assertEquals(res.status, 405);
    assertEquals((await res.json()).error, "method_not_allowed");
  });
});

Deno.test("verificar-sat-lote: sin Bearer token responde 401", async () => {
  await withMockedRuntime(() => { throw new Error("unexpected fetch"); }, async (handler) => {
    const res = await handler(new Request("https://mock.invalid/", { method: "POST" }));
    assertEquals(res.status, 401);
    assertEquals((await res.json()).error, "unauthorized");
  });
});

Deno.test("verificar-sat-lote: sin organización asociada responde 422", async () => {
  await withMockedRuntime((url) => {
    if (url.pathname === "/auth/v1/user") return jsonRes({ id: "user-1" });
    if (url.pathname === "/rest/v1/organization_members") return jsonRes([]);
    throw new Error(`Unexpected fetch: ${url.href}`);
  }, async (handler) => {
    const res = await handler(new Request("https://mock.invalid/", {
      method: "POST",
      headers: { Authorization: "Bearer tok" },
      body: JSON.stringify({}),
    }));
    assertEquals(res.status, 422);
    assertEquals((await res.json()).error, "organizacion_no_encontrada");
  });
});

Deno.test("verificar-sat-lote: usuario ajeno a la organización responde 403", async () => {
  await withMockedRuntime((url) => {
    if (url.pathname === "/auth/v1/user") return jsonRes({ id: "user-1" });
    if (url.pathname === "/rest/v1/user_roles") return jsonRes([]);
    if (url.pathname === "/rest/v1/organization_members") return jsonRes([]);
    throw new Error(`Unexpected fetch: ${url.href}`);
  }, async (handler) => {
    const res = await handler(new Request("https://mock.invalid/", {
      method: "POST",
      headers: { Authorization: "Bearer tok" },
      body: JSON.stringify({ organization_id: ORG_ID }),
    }));
    assertEquals(res.status, 403);
    assertEquals((await res.json()).error, "forbidden");
  });
});

Deno.test("verificar-sat-lote: rol de sólo lectura (viewer) responde 403", async () => {
  await withMockedRuntime((url) => {
    if (url.pathname === "/auth/v1/user") return jsonRes({ id: "user-1" });
    if (url.pathname === "/rest/v1/user_roles") return jsonRes([]);
    if (url.pathname === "/rest/v1/organization_members") {
      return jsonRes([{ id: "m-1", organization_id: ORG_ID, role: "viewer" }]);
    }
    throw new Error(`Unexpected fetch: ${url.href}`);
  }, async (handler) => {
    const res = await handler(new Request("https://mock.invalid/", {
      method: "POST",
      headers: { Authorization: "Bearer tok" },
      body: JSON.stringify({ organization_id: ORG_ID }),
    }));
    assertEquals(res.status, 403);
    assertEquals((await res.json()).error, "forbidden");
  });
});

Deno.test("verificar-sat-lote: check_ratelimit error falla cerrado con 503", async () => {
  await withMockedRuntime((url) => {
    if (url.pathname === "/auth/v1/user") return jsonRes({ id: "user-1" });
    if (url.pathname === "/rest/v1/user_roles") return jsonRes([]);
    if (url.pathname === "/rest/v1/organization_members") return jsonRes([{ id: "m-1", organization_id: ORG_ID, role: "contador" }]);
    if (url.pathname === "/rest/v1/rpc/check_ratelimit") return jsonRes({ message: "db error" }, 500);
    throw new Error(`Unexpected fetch: ${url.href}`);
  }, async (handler) => {
    const res = await handler(new Request("https://mock.invalid/", {
      method: "POST",
      headers: { Authorization: "Bearer tok" },
      body: JSON.stringify({ organization_id: ORG_ID }),
    }));
    assertEquals(res.status, 503);
    assertEquals((await res.json()).error, "rate_limit_unavailable");
  });
});

Deno.test("verificar-sat-lote: check_ratelimit ok=false responde 429 con Retry-After", async () => {
  await withMockedRuntime((url) => {
    if (url.pathname === "/auth/v1/user") return jsonRes({ id: "user-1" });
    if (url.pathname === "/rest/v1/user_roles") return jsonRes([]);
    if (url.pathname === "/rest/v1/organization_members") return jsonRes([{ id: "m-1", organization_id: ORG_ID, role: "contador" }]);
    if (url.pathname === "/rest/v1/rpc/check_ratelimit") return jsonRes({ ok: false, retry_after: 35 });
    throw new Error(`Unexpected fetch: ${url.href}`);
  }, async (handler) => {
    const res = await handler(new Request("https://mock.invalid/", {
      method: "POST",
      headers: { Authorization: "Bearer tok" },
      body: JSON.stringify({ organization_id: ORG_ID }),
    }));
    assertEquals(res.status, 429);
    assertEquals(res.headers.get("Retry-After"), "35");
    assertEquals((await res.json()).error, "rate_limited");
  });
});

Deno.test("verificar-sat-lote: sin RFC de organización responde 422", async () => {
  await withMockedRuntime((url) => {
    if (url.pathname === "/auth/v1/user") return jsonRes({ id: "user-1" });
    if (url.pathname === "/rest/v1/user_roles") return jsonRes([]);
    if (url.pathname === "/rest/v1/organization_members") return jsonRes([{ id: "m-1", organization_id: ORG_ID, role: "contador" }]);
    if (url.pathname === "/rest/v1/rpc/check_ratelimit") return jsonRes({ ok: true });
    if (url.pathname === "/rest/v1/configuracion") return jsonRes([]);
    if (url.pathname === "/rest/v1/organizations") return jsonRes([{ rfc: null }]);
    throw new Error(`Unexpected fetch: ${url.href}`);
  }, async (handler) => {
    const res = await handler(new Request("https://mock.invalid/", {
      method: "POST",
      headers: { Authorization: "Bearer tok" },
      body: JSON.stringify({ organization_id: ORG_ID }),
    }));
    assertEquals(res.status, 422);
    assertEquals((await res.json()).error, "rfc_organizacion_faltante");
  });
});

Deno.test("verificar-sat-lote: barrido exitoso consulta SAT y actualiza factura", async () => {
  let updated = false;
  await withMockedRuntime((url, init) => {
    if (url.pathname === "/auth/v1/user") return jsonRes({ id: "user-1" });
    if (url.pathname === "/rest/v1/user_roles") return jsonRes([]);
    if (url.pathname === "/rest/v1/organization_members") return jsonRes([{ id: "m-1", organization_id: ORG_ID, role: "contador" }]);
    if (url.pathname === "/rest/v1/rpc/check_ratelimit") return jsonRes({ ok: true });
    if (url.pathname === "/rest/v1/organizations") return jsonRes([{ rfc: "AAA010101AAA" }]);
    if (url.pathname === "/rest/v1/proveedor_facturas" && (!init?.method || init.method === "GET")) {
      return jsonRes([{
        id: "fac-1",
        folio_interno: "F-100",
        folio_proveedor: "FP-100",
        proveedor_nombre: "Proveedor SA",
        rfc_proveedor: "BBB010101BBB",
        uuid_fiscal: "11111111-2222-3333-4444-555555555555",
        total: 1160,
        estado: "pendiente",
      }]);
    }
    if (url.pathname === "/rest/v1/proveedor_facturas" && init?.method === "PATCH") {
      updated = true;
      return jsonRes([]);
    }
    if (url.hostname === "consultaqr.facturaelectronica.sat.gob.mx") {
      return new Response(SOAP_VIGENTE, { status: 200, headers: { "Content-Type": "text/xml" } });
    }
    throw new Error(`Unexpected fetch: ${init?.method ?? "GET"} ${url.href}`);
  }, async (handler) => {
    const res = await handler(new Request("https://mock.invalid/", {
      method: "POST",
      headers: { Authorization: "Bearer tok" },
      body: JSON.stringify({ organization_id: ORG_ID, limite: 10 }),
    }));
    assertEquals(res.status, 200);
    const body = await res.json();
    assertEquals(body.total, 1);
    assertEquals(body.procesadas, 1);
    assertEquals(body.resumen.Vigente, 1);
    assertEquals(body.canceladas.length, 0);
    assertEquals(updated, true);
  });
});
