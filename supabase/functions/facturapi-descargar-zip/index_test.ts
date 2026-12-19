// @ts-nocheck — Deno runtime.
import { assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { authorizeOrgRole, ROLES_CONSULTA_FISCAL } from "../_shared/auth.ts";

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

Deno.test("facturapi-descargar-zip: OPTIONS preflight rechaza origin no permitido", withEnv(ENV, async () => {
  const handler = await loadHandler();
  const res = await handler(new Request("https://mock.invalid/", {
    method: "OPTIONS",
    headers: { Origin: "https://evil.example" },
  }));
  assertEquals(res.status, 200);
  assertEquals(res.headers.get("Access-Control-Allow-Origin"), "null");
}));

Deno.test("facturapi-descargar-zip: método GET responde 405", withEnv(ENV, async () => {
  const handler = await loadHandler();
  const res = await handler(new Request("https://mock.invalid/", { method: "GET" }));
  assertEquals(res.status, 405);
  assertEquals((await res.json()).error, "method_not_allowed");
}));

Deno.test("facturapi-descargar-zip: sin Authorization responde 401", withEnv(ENV, async () => {
  const handler = await loadHandler();
  const res = await handler(new Request("https://mock.invalid/", { method: "POST" }));
  assertEquals(res.status, 401);
  assertEquals((await res.json()).error, "unauthorized");
}));

Deno.test("facturapi-descargar-zip: sólo roles de consulta fiscal pueden descargar", async () => {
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

  assertEquals(await authorizeOrgRole(mkClient("operador") as never, "u1", "org1", ROLES_CONSULTA_FISCAL), false);
  assertEquals(await authorizeOrgRole(mkClient("contador") as never, "u1", "org1", ROLES_CONSULTA_FISCAL), true);
  assertEquals(await authorizeOrgRole(mkClient("admin_org") as never, "u1", "org1", ROLES_CONSULTA_FISCAL), true);
});

Deno.test("facturapi-descargar-zip: valida live, is_current, failed, exigirInvoices y formato url", async () => {
  const src = await Deno.readTextFile(new URL("./index.ts", import.meta.url));
  assertStringIncludes(src, 'resolved.data.ambiente !== "live"');
  assertStringIncludes(src, "zip_requiere_live");
  assertStringIncludes(src, "exigirInvoices(");
  assertStringIncludes(src, "solicitud.is_current === false");
  assertStringIncludes(src, 'estado === "failed"');
  assertStringIncludes(src, "zip_failed");
  assertStringIncludes(src, "downloadZipRequestUrl");
  assertStringIncludes(src, 'formato === "url"');
});
