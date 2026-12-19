// @ts-nocheck — Deno runtime.
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";

const ENV = {
  SUPABASE_URL: "https://mock.supabase.co",
  SUPABASE_ANON_KEY: "anon-key",
  SUPABASE_SERVICE_ROLE_KEY: "service-key",
  SENTRY_DSN: undefined,
};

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

  const prev = new Map<string, string | undefined>();
  for (const [k, v] of Object.entries(ENV)) {
    prev.set(k, Deno.env.get(k));
    if (v === undefined) Deno.env.delete(k);
    else Deno.env.set(k, v);
  }

  globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    return await fetchHandler(url, init);
  };

  try {
    const { handler } = await import("./handler.ts");
    await fn(handler);
  } finally {
    await new Promise((r) => originalTimeout(r, 0));
    for (const id of intervals) clearInterval(id);
    for (const id of timeouts) clearTimeout(id);
    globalThis.setTimeout = originalTimeout;
    globalThis.setInterval = originalInterval;
    globalThis.fetch = originalFetch;
    for (const [k, v] of prev.entries()) {
      if (v === undefined) Deno.env.delete(k);
      else Deno.env.set(k, v);
    }
  }
}

const jsonRes = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function makeRequest() {
  return new Request("https://mock.invalid/", {
    method: "POST",
    headers: { Authorization: "Bearer tok", "Content-Type": "application/json" },
    body: JSON.stringify({
      embarque_id: "11111111-1111-4111-8111-111111111111",
      regla: "docs_pendientes",
      detalle: "Falta BL",
    }),
  });
}

Deno.test("auditoria-explicar-hallazgo: rol viewer recibe 403", async () => {
  await withMockedRuntime((url) => {
    if (url.pathname === "/auth/v1/user") return jsonRes({ id: "u-1" });
    if (url.pathname === "/rest/v1/embarques") return jsonRes({ organization_id: "org-1" });
    if (url.pathname === "/rest/v1/user_roles") return jsonRes(null);
    if (url.pathname === "/rest/v1/organization_members") return jsonRes({ role: "viewer" });
    return jsonRes({ error: "unexpected" }, 500);
  }, async (handler) => {
    const res = await handler(makeRequest());
    assertEquals(res.status, 403);
  });
});

Deno.test("auditoria-explicar-hallazgo: check_ratelimit ok=false responde 429", async () => {
  await withMockedRuntime((url) => {
    if (url.pathname === "/auth/v1/user") return jsonRes({ id: "u-1" });
    if (url.pathname === "/rest/v1/embarques") return jsonRes({ organization_id: "org-1" });
    if (url.pathname === "/rest/v1/user_roles") return jsonRes(null);
    if (url.pathname === "/rest/v1/organization_members") return jsonRes({ role: "operador" });
    if (url.pathname === "/rest/v1/rpc/check_ratelimit") return jsonRes({ ok: false, retry_after: 42 });
    return jsonRes({ error: "unexpected" }, 500);
  }, async (handler) => {
    const res = await handler(makeRequest());
    assertEquals(res.status, 429);
    assertEquals(res.headers.get("Retry-After"), "42");
  });
});

Deno.test("auditoria-explicar-hallazgo: check_ratelimit error falla cerrado con 503", async () => {
  await withMockedRuntime((url) => {
    if (url.pathname === "/auth/v1/user") return jsonRes({ id: "u-1" });
    if (url.pathname === "/rest/v1/embarques") return jsonRes({ organization_id: "org-1" });
    if (url.pathname === "/rest/v1/user_roles") return jsonRes(null);
    if (url.pathname === "/rest/v1/organization_members") return jsonRes({ role: "operador" });
    if (url.pathname === "/rest/v1/rpc/check_ratelimit") return jsonRes({ message: "db error" }, 500);
    return jsonRes({ error: "unexpected" }, 500);
  }, async (handler) => {
    const res = await handler(makeRequest());
    assertEquals(res.status, 503);
    assertEquals(res.headers.get("Retry-After"), "30");
  });
});

Deno.test("auditoria-explicar-hallazgo: filtra deleted_at null en conceptos, facturas y proformas", async () => {
  const src = await Deno.readTextFile(new URL("./handler.ts", import.meta.url));
  for (const tabla of ["conceptos_venta", "conceptos_costo", "facturas", "proformas"]) {
    const linea = src.split("\n").find((l) => l.includes(`adminClient.from("${tabla}")`)) ?? "";
    assertEquals(linea.includes('.is("deleted_at", null)'), true, `Falta deleted_at null en ${tabla}`);
  }
});
