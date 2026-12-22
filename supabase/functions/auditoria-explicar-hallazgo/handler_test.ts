// @ts-nocheck — Deno runtime.
import { AI_GATEWAY_MODEL } from "../_shared/aiGateway.ts";
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";

const ENV = {
  SUPABASE_URL: "https://mock.supabase.co",
  SUPABASE_ANON_KEY: "anon-key",
  SUPABASE_SERVICE_ROLE_KEY: "service-key",
  SENTRY_DSN: undefined,
  SENTRY_DSN_EDGE: undefined,
  LOVABLE_API_KEY: "test-key",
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

Deno.test("auditoria-explicar-hallazgo: regla/detalle no string o excesivos responden 400", async () => {
  await withMockedRuntime((url) => {
    if (url.pathname === "/auth/v1/user") return jsonRes({ id: "u-1" });
    return jsonRes({ error: "unexpected" }, 500);
  }, async (handler) => {
    const badType = await handler(new Request("https://mock.invalid/", {
      method: "POST",
      headers: { Authorization: "Bearer tok", "Content-Type": "application/json" },
      body: JSON.stringify({ embarque_id: "11111111-1111-4111-8111-111111111111", regla: 123, detalle: "ok" }),
    }));
    assertEquals(badType.status, 400);
    const tooLong = await handler(new Request("https://mock.invalid/", {
      method: "POST",
      headers: { Authorization: "Bearer tok", "Content-Type": "application/json" },
      body: JSON.stringify({ embarque_id: "11111111-1111-4111-8111-111111111111", regla: "r".repeat(121), detalle: "ok" }),
    }));
    assertEquals(tooLong.status, 400);
  });
});

Deno.test("auditoria-explicar-hallazgo: TimeoutError de IA se mapea a 504", async () => {
  await withMockedRuntime((url) => {
    if (url.pathname === "/auth/v1/user") return jsonRes({ id: "u-1" });
    if (url.pathname === "/rest/v1/embarques") return jsonRes({ organization_id: "org-1" });
    if (url.pathname === "/rest/v1/user_roles") return jsonRes(null);
    if (url.pathname === "/rest/v1/organization_members") return jsonRes({ role: "operador" });
    if (url.pathname === "/rest/v1/rpc/check_ratelimit") return jsonRes({ ok: true });
    if (url.pathname.startsWith("/rest/v1/")) return jsonRes([]);
    if (url.hostname === "ai.gateway.lovable.dev") {
      throw new DOMException("timed out", "TimeoutError");
    }
    return jsonRes({ error: "unexpected" }, 500);
  }, async (handler) => {
    const prevKey = Deno.env.get("LOVABLE_API_KEY");
    Deno.env.set("LOVABLE_API_KEY", "test-key");
    try {
      const res = await handler(makeRequest());
      assertEquals(res.status, 504);
    } finally {
      if (prevKey === undefined) Deno.env.delete("LOVABLE_API_KEY");
      else Deno.env.set("LOVABLE_API_KEY", prevKey);
    }
  });
});

Deno.test("explicación de auditoría indica el modelo servido y descarta texto vacío, truncado o inválido", async () => {
  let content: unknown = "  Hallazgo de prueba  ";
  let finish = "stop";
  let status = 200;
  let organization = "";
  let model = "";
  await withMockedRuntime((url, init) => {
    if (url.pathname === "/auth/v1/user") return jsonRes({ id: "u-1" });
    if (url.pathname === "/rest/v1/embarques") {
      if (url.searchParams.has("organization_id")) organization = url.searchParams.get("organization_id");
      return jsonRes({ organization_id: "org-1", expediente: "E-1" });
    }
    if (url.pathname === "/rest/v1/user_roles") return jsonRes(null);
    if (url.pathname === "/rest/v1/organization_members") return jsonRes({ role: "operador" });
    if (url.pathname === "/rest/v1/rpc/check_ratelimit") return jsonRes({ ok: true });
    if (url.pathname.startsWith("/rest/v1/")) return jsonRes([]);
    if (url.hostname === "ai.gateway.lovable.dev") {
      model = JSON.parse(String(init?.body)).model;
      return jsonRes({ model: "gemini-4-hydrogen", choices: [{ message: { content }, finish_reason: finish }] }, status);
    }
    throw new Error("Petición no simulada");
  }, async (handler) => {
    const ok = await handler(makeRequest());
    assertEquals(ok.status, 200);
    assertEquals(await ok.json(), { explicacion: "Hallazgo de prueba", modelo: "gemini-4-hydrogen" });
    assertEquals(organization, "eq.org-1");
    assertEquals(model, AI_GATEWAY_MODEL);
    finish = "length";
    assertEquals((await handler(makeRequest())).status, 500);
    finish = "stop";
    for (content of [" ", {}, "x".repeat(12_001)]) {
      assertEquals((await handler(makeRequest())).status, 422);
    }
    for (status of [402, 429]) assertEquals((await handler(makeRequest())).status, status);
  });
});
