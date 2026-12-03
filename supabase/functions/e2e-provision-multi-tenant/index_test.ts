// @ts-nocheck — Deno runtime.
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { primerNombreOrgNoPermitido } from "./orgNameAllowlist.ts";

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

Deno.test("e2e-provision-multi-tenant: OPTIONS responde 200 ok", withEnv({}, async () => {
  const handler = await loadHandler();
  const res = await handler(new Request("https://mock.invalid/", { method: "OPTIONS" }));
  assertEquals(res.status, 200);
}));

Deno.test("e2e-provision-multi-tenant: método GET responde 405", withEnv({}, async () => {
  const handler = await loadHandler();
  const res = await handler(new Request("https://mock.invalid/", { method: "GET" }));
  assertEquals(res.status, 405);
  assertEquals((await res.json()).error, "method_not_allowed");
}));

Deno.test("e2e-provision-multi-tenant: sin E2E_PROVISION_SECRET responde 500", withEnv({
  E2E_PROVISION_SECRET: undefined,
}, async () => {
  const handler = await loadHandler();
  const res = await handler(new Request("https://mock.invalid/", { method: "POST" }));
  assertEquals(res.status, 500);
  assertEquals((await res.json()).error, "e2e_provision_secret_not_configured");
}));

Deno.test("e2e-provision-multi-tenant: secreto incorrecto responde 401", withEnv({
  E2E_PROVISION_SECRET: "secret-123",
}, async () => {
  const handler = await loadHandler();
  const res = await handler(new Request("https://mock.invalid/", {
    method: "POST",
    headers: { "x-e2e-secret": "wrong" },
  }));
  assertEquals(res.status, 401);
  assertEquals((await res.json()).error, "unauthorized");
}));

Deno.test("e2e-provision-multi-tenant: JSON inválido con secreto correcto responde 400", withEnv({
  E2E_PROVISION_SECRET: "secret-123",
  SUPABASE_URL: "https://mock.supabase.co",
  SUPABASE_SERVICE_ROLE_KEY: "service-key",
}, async () => {
  const handler = await loadHandler();
  const res = await handler(new Request("https://mock.invalid/", {
    method: "POST",
    headers: { "x-e2e-secret": "secret-123" },
    body: "{bad",
  }));
  assertEquals(res.status, 400);
  assertEquals((await res.json()).error, "invalid_json");
}));

Deno.test("e2e-provision-multi-tenant: orgNameAllowlist bloquea nombres reales", () => {
  assertEquals(primerNombreOrgNoPermitido(["E2E-Org-A", "TEST Org B"]), null);
  assertEquals(primerNombreOrgNoPermitido(["E2E-Org-A", "Cliente Real SA"]), "Cliente Real SA");
});
