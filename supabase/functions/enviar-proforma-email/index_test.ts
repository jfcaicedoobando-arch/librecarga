// @ts-nocheck — Deno runtime.
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { destinatariosAjenos } from "./destinatarios.ts";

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

Deno.test("enviar-proforma-email: OPTIONS preflight responde strict CORS", withEnv({}, async () => {
  const handler = await loadHandler();
  const res = await handler(new Request("https://mock.invalid/", {
    method: "OPTIONS",
    headers: { Origin: "https://evil.example" },
  }));
  assertEquals(res.status, 200);
  assertEquals(res.headers.get("Access-Control-Allow-Origin"), "null");
}));

Deno.test("enviar-proforma-email: método GET responde 405", withEnv({}, async () => {
  const handler = await loadHandler();
  const res = await handler(new Request("https://mock.invalid/", { method: "GET" }));
  assertEquals(res.status, 405);
  assertEquals((await res.json()).error, "Method not allowed");
}));

Deno.test("enviar-proforma-email: sin env de Supabase responde 500", withEnv({
  SUPABASE_URL: undefined,
  SUPABASE_ANON_KEY: undefined,
  SUPABASE_SERVICE_ROLE_KEY: undefined,
}, async () => {
  const handler = await loadHandler();
  const res = await handler(new Request("https://mock.invalid/", { method: "POST" }));
  assertEquals(res.status, 500);
}));

Deno.test("enviar-proforma-email: sin Bearer token responde 401", withEnv({
  SUPABASE_URL: "https://mock.supabase.co",
  SUPABASE_ANON_KEY: "anon-key",
  SUPABASE_SERVICE_ROLE_KEY: "service-key",
}, async () => {
  const handler = await loadHandler();
  const res = await handler(new Request("https://mock.invalid/", { method: "POST" }));
  assertEquals(res.status, 401);
  assertEquals((await res.json()).error, "Missing authorization");
}));

Deno.test("enviar-proforma-email: destinatariosAjenos rechaza correos fuera del cliente", async () => {
  const fakeAdmin = {
    from(table: string) {
      const chain: Record<string, unknown> = {
        select: () => chain,
        eq: () => chain,
        is: () => chain,
        not: () => chain,
        order: () => chain,
        maybeSingle: () => {
          if (table === "proformas") {
            return Promise.resolve({ data: { organization_id: "org-1", cliente_id: "cli-1" }, error: null });
          }
          if (table === "organization_members") {
            return Promise.resolve({ data: { user_id: "u-1" }, error: null });
          }
          if (table === "clientes") {
            return Promise.resolve({ data: { email: "cliente@empresa.com" }, error: null });
          }
          return Promise.resolve({ data: null, error: null });
        },
        then: (resolve: (v: unknown) => void) => {
          if (table === "contactos_cliente") {
            return Promise.resolve({ data: [{ email: "contacto@empresa.com" }], error: null }).then(resolve);
          }
          return Promise.resolve({ data: [], error: null }).then(resolve);
        },
      };
      return chain;
    },
  };

  const ok = await destinatariosAjenos(fakeAdmin as never, "prof-1", "u-1", ["cliente@empresa.com"]);
  assertEquals(ok, null);
  const contacto = await destinatariosAjenos(fakeAdmin as never, "prof-1", "u-1", ["contacto@empresa.com"]);
  assertEquals(contacto, null);

  const ajeno = await destinatariosAjenos(fakeAdmin as never, "prof-1", "u-1", ["externo@otro.com"]);
  assertEquals(ajeno?.code, "DESTINATARIO_NO_PERMITIDO");
});

Deno.test("enviar-proforma-email: super_admin sin membresía no salta allowlist", async () => {
  const fakeAdmin = {
    from(table: string) {
      const chain: Record<string, unknown> = {
        select: () => chain,
        eq: () => chain,
        is: () => chain,
        not: () => chain,
        order: () => chain,
        maybeSingle: () => {
          if (table === "proformas") {
            return Promise.resolve({ data: { organization_id: "org-1", cliente_id: "cli-1" }, error: null });
          }
          if (table === "organization_members") return Promise.resolve({ data: null, error: null });
          if (table === "user_roles") return Promise.resolve({ data: { role: "super_admin" }, error: null });
          if (table === "clientes") return Promise.resolve({ data: { email: "cliente@empresa.com" }, error: null });
          return Promise.resolve({ data: null, error: null });
        },
        then: (resolve: (v: unknown) => void) => Promise.resolve({ data: [], error: null }).then(resolve),
      };
      return chain;
    },
  };
  const ajeno = await destinatariosAjenos(fakeAdmin as never, "prof-1", "u-super", ["evil@externo.com"]);
  assertEquals(ajeno?.code, "DESTINATARIO_NO_PERMITIDO");
});

Deno.test("enviar-proforma-email: rol viewer en organization_members recibe 403", withEnv({
  SUPABASE_URL: "https://mock.supabase.co",
  SUPABASE_ANON_KEY: "anon-key",
  SUPABASE_SERVICE_ROLE_KEY: "service-key",
  SENTRY_DSN: undefined,
}, async () => {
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

  globalThis.fetch = ((input: string | URL | Request) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const jsonRes = (body: unknown, status = 200) =>
      Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));
    if (url.pathname === "/auth/v1/user") return jsonRes({ id: "u-viewer", email: "viewer@org.com" });
    if (url.pathname === "/rest/v1/proformas") return jsonRes({ organization_id: "org-1" });
    if (url.pathname === "/rest/v1/user_roles") return jsonRes(null);
    if (url.pathname === "/rest/v1/organization_members") return jsonRes({ role: "viewer" });
    return jsonRes({ error: "unexpected_fetch" }, 500);
  }) as typeof fetch;
  try {
    const handler = await loadHandler();
    const res = await handler(new Request("https://mock.invalid/", {
      method: "POST",
      headers: { Authorization: "Bearer tok", "Content-Type": "application/json" },
      body: JSON.stringify({
        proforma_id: "11111111-1111-4111-8111-111111111111",
        destinatarios: [{ email: "cliente@empresa.com" }],
      }),
    }));
    assertEquals(res.status, 403);
    assertEquals((await res.json()).error, "No tienes permiso para enviar esta proforma");
  } finally {
    await new Promise((r) => originalTimeout(r, 0));
    for (const id of intervals) clearInterval(id);
    for (const id of timeouts) clearTimeout(id);
    globalThis.setTimeout = originalTimeout;
    globalThis.setInterval = originalInterval;
    globalThis.fetch = originalFetch;
  }
}));
