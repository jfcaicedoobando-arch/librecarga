// @ts-nocheck — Deno runtime.
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";

function withEnv(vars: Record<string, string | undefined>, fn: () => Promise<void>) {
  return async () => {
    const prev = new Map<string, string | undefined>();
    for (const [k, v] of Object.entries(vars)) {
      prev.set(k, Deno.env.get(k));
      if (v === undefined) Deno.env.delete(k);
      else Deno.env.set(k, v);
    }
    try {
      await fn();
    } finally {
      for (const [k, v] of prev.entries()) {
        if (v === undefined) Deno.env.delete(k);
        else Deno.env.set(k, v);
      }
    }
  };
}

const ENV = {
  SUPABASE_URL: "https://mock.supabase.co",
  SUPABASE_ANON_KEY: "anon-key",
  SUPABASE_SERVICE_ROLE_KEY: "service-key",
};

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

Deno.test("auditoria-explicar-hallazgo: rol viewer recibe 403", withEnv(ENV, async () => {
  const { handler } = await import("./handler.ts");
  const originalFetch = globalThis.fetch;
  globalThis.fetch = ((input: string | URL | Request) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const jsonRes = (body: unknown, status = 200) =>
      Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));
    if (url.pathname === "/auth/v1/user") return jsonRes({ id: "u-1" });
    if (url.pathname === "/rest/v1/embarques") return jsonRes({ organization_id: "org-1" });
    if (url.pathname === "/rest/v1/user_roles") return jsonRes(null);
    if (url.pathname === "/rest/v1/organization_members") return jsonRes({ role: "viewer" });
    return jsonRes({ error: "unexpected" }, 500);
  }) as typeof fetch;
  try {
    const res = await handler(makeRequest());
    assertEquals(res.status, 403);
  } finally {
    globalThis.fetch = originalFetch;
  }
}));

Deno.test("auditoria-explicar-hallazgo: check_ratelimit ok=false responde 429", withEnv(ENV, async () => {
  const { handler } = await import("./handler.ts");
  const originalFetch = globalThis.fetch;
  globalThis.fetch = ((input: string | URL | Request) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const jsonRes = (body: unknown, status = 200) =>
      Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));
    if (url.pathname === "/auth/v1/user") return jsonRes({ id: "u-1" });
    if (url.pathname === "/rest/v1/embarques") return jsonRes({ organization_id: "org-1" });
    if (url.pathname === "/rest/v1/user_roles") return jsonRes(null);
    if (url.pathname === "/rest/v1/organization_members") return jsonRes({ role: "operador" });
    if (url.pathname === "/rest/v1/rpc/check_ratelimit") return jsonRes({ ok: false, retry_after: 42 });
    return jsonRes({ error: "unexpected" }, 500);
  }) as typeof fetch;
  try {
    const res = await handler(makeRequest());
    assertEquals(res.status, 429);
    assertEquals(res.headers.get("Retry-After"), "42");
  } finally {
    globalThis.fetch = originalFetch;
  }
}));

Deno.test("auditoria-explicar-hallazgo: check_ratelimit error falla cerrado con 503", withEnv(ENV, async () => {
  const { handler } = await import("./handler.ts");
  const originalFetch = globalThis.fetch;
  globalThis.fetch = ((input: string | URL | Request) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const jsonRes = (body: unknown, status = 200) =>
      Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));
    if (url.pathname === "/auth/v1/user") return jsonRes({ id: "u-1" });
    if (url.pathname === "/rest/v1/embarques") return jsonRes({ organization_id: "org-1" });
    if (url.pathname === "/rest/v1/user_roles") return jsonRes(null);
    if (url.pathname === "/rest/v1/organization_members") return jsonRes({ role: "operador" });
    if (url.pathname === "/rest/v1/rpc/check_ratelimit") return jsonRes({ message: "db error" }, 500);
    return jsonRes({ error: "unexpected" }, 500);
  }) as typeof fetch;
  try {
    const res = await handler(makeRequest());
    assertEquals(res.status, 503);
    assertEquals(res.headers.get("Retry-After"), "30");
  } finally {
    globalThis.fetch = originalFetch;
  }
}));
