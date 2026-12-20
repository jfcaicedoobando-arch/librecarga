// @ts-nocheck — Deno runtime.
import { assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { authorizeOrgRole, ROLES_EMISOR_FISCAL } from "../_shared/auth.ts";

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

function withEnv(vars: Record<string, string>, fn: () => Promise<void>) {
  return async () => {
    const prev = new Map<string, string | undefined>();
    for (const [k, v] of Object.entries(vars)) {
      prev.set(k, Deno.env.get(k));
      Deno.env.set(k, v);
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

Deno.test("facturapi-test-conexion: usa wrapEdgeHandler", async () => {
  const src = await Deno.readTextFile(new URL("./index.ts", import.meta.url));
  assertStringIncludes(src, "wrapEdgeHandler");
});

Deno.test("facturapi-test-conexion: OPTIONS preflight rechaza origin no permitido", withEnv(ENV, async () => {
  const handler = await loadHandler();
  const res = await handler(new Request("https://mock.invalid/", {
    method: "OPTIONS",
    headers: { Origin: "https://evil.example" },
  }));
  assertEquals(res.status, 200);
  assertEquals(res.headers.get("Access-Control-Allow-Origin"), "null");
}));

Deno.test("facturapi-test-conexion: método GET responde 405", withEnv(ENV, async () => {
  const handler = await loadHandler();
  const res = await handler(new Request("https://mock.invalid/", { method: "GET" }));
  assertEquals(res.status, 405);
  assertEquals((await res.json()).error, "method_not_allowed");
}));

Deno.test("facturapi-test-conexion: body inválido responde 400", withEnv(ENV, async () => {
  const handler = await loadHandler();
  const res = await handler(new Request("https://mock.invalid/", {
    method: "POST",
    body: JSON.stringify({ organization_id: "org-1", ambiente: "staging" }),
  }));
  assertEquals(res.status, 400);
  assertEquals((await res.json()).error, "invalid_body");
}));

const ORG_UUID = "11111111-1111-4111-8111-111111111111";

Deno.test("facturapi-test-conexion: rechaza organization_id no UUID con 400", withEnv(ENV, async () => {
  const handler = await loadHandler();
  const res = await handler(new Request("https://mock.invalid/", {
    method: "POST",
    body: JSON.stringify({ organization_id: "org-1", ambiente: "sandbox" }),
  }));
  assertEquals(res.status, 400);
  assertEquals((await res.json()).error, "invalid_body");
}));

Deno.test("facturapi-test-conexion: sin Bearer token responde 401", withEnv(ENV, async () => {
  const handler = await loadHandler();
  const res = await handler(new Request("https://mock.invalid/", {
    method: "POST",
    body: JSON.stringify({ organization_id: ORG_UUID, ambiente: "sandbox" }),
  }));
  assertEquals(res.status, 401);
  assertEquals((await res.json()).error, "unauthorized");
}));

Deno.test("facturapi-test-conexion: sólo roles emisores fiscales pasan authorizeOrgRole", async () => {
  const mkClient = (role: string | null) => ({
    from(table: string) {
      const data = table === "organization_members" && role ? { role } : null;
      const chain = {
        select: () => chain,
        eq: () => chain,
        maybeSingle: () => Promise.resolve({ data, error: null }),
      };
      return chain;
    },
  });

  assertEquals(await authorizeOrgRole(mkClient("viewer") as never, "u1", "org1", ROLES_EMISOR_FISCAL), false);
  assertEquals(await authorizeOrgRole(mkClient("contador") as never, "u1", "org1", ROLES_EMISOR_FISCAL), true);
});

Deno.test("facturapi-test-conexion: llama /organizations/me y devuelve legal.legal_name, is_production_ready y pending_steps", withEnv({
  ...ENV,
  FACTURAPI_KEY_TEST_SANDBOX: "sk_test_mock_key",
}, async () => {
  const originalFetch = globalThis.fetch;
  const originalAbortTimeout = AbortSignal.timeout;
  const calledUrls: string[] = [];
  AbortSignal.timeout = () => new AbortController().signal;
  globalThis.fetch = async (input: string | URL | Request, _init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    calledUrls.push(url);
    if (url.includes("/auth/v1/user")) {
      return new Response(JSON.stringify({ id: "u1", email: "contador@test.mx" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (url.includes("/rest/v1/user_roles")) {
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (url.includes("/rest/v1/organization_members")) {
      return new Response(JSON.stringify([{ role: "contador" }]), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (url.includes("/rest/v1/facturapi_credenciales")) {
      return new Response(JSON.stringify([{
        ambiente: "sandbox",
        api_key_sandbox_vault_id: null,
        api_key_live_vault_id: null,
        api_key_sandbox_secret_name: "FACTURAPI_KEY_TEST_SANDBOX",
        api_key_live_secret_name: null,
        facturapi_org_id: "org_stale_123",
      }]), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (url === "https://www.facturapi.io/v2/organizations/me") {
      return new Response(JSON.stringify({
        id: "org_me_456",
        legal: { legal_name: "LibreCarga QA", name: "LibreCarga" },
        is_production_ready: true,
        pending_steps: [{ type: "logo", description: "Sube tu logotipo" }],
      }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    return new Response(JSON.stringify({ error: "unexpected_url", url }), { status: 500 });
  };

  try {
    const handler = await loadHandler();
    const res = await handler(new Request("https://mock.invalid/", {
      method: "POST",
      headers: { Authorization: "Bearer valid-token", "Content-Type": "application/json" },
      body: JSON.stringify({ organization_id: ORG_UUID, ambiente: "sandbox" }),
    }));
    assertEquals(res.status, 200);
    const body = await res.json();
    assertEquals(body.ok, true);
    assertEquals(body.ambiente, "sandbox");
    assertEquals(body.facturapi_org_id, "org_me_456");
    assertEquals(body.nombre, "LibreCarga QA");
    assertEquals(body.is_production_ready, true);
    assertEquals(body.pending_steps, [{ type: "logo", description: "Sube tu logotipo" }]);
    assertEquals(calledUrls.some((u) => u.includes("org_stale_123")), false);
    assertEquals(calledUrls.includes("https://www.facturapi.io/v2/organizations/me"), true);
  } finally {
    globalThis.fetch = originalFetch;
    AbortSignal.timeout = originalAbortTimeout;
  }
}));

Deno.test("facturapi-test-conexion: fuente llama /organizations/me sin fallback por facturapiOrgId", async () => {
  const src = await Deno.readTextFile(new URL("./index.ts", import.meta.url));
  assertStringIncludes(src, "${FACTURAPI_BASE}/organizations/me");
  assertEquals(src.includes("saved-org-id-not-found"), false);
  assertStringIncludes(src, "me?.legal?.legal_name ?? me?.legal?.name ?? me?.legal_name ?? me?.name ?? null");
  assertStringIncludes(src, "is_production_ready");
  assertStringIncludes(src, "pending_steps");
});
