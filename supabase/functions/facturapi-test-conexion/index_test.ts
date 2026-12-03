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

Deno.test("facturapi-test-conexion: sin Bearer token responde 401", withEnv(ENV, async () => {
  const handler = await loadHandler();
  const res = await handler(new Request("https://mock.invalid/", {
    method: "POST",
    body: JSON.stringify({ organization_id: "org-1", ambiente: "sandbox" }),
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
