// @ts-nocheck — Deno runtime.
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { primerEmailNoPermitido } from "./emailAllowlist.ts";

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

Deno.test("e2e-provision-users: OPTIONS responde 200 ok", withEnv({}, async () => {
  const handler = await loadHandler();
  const res = await handler(new Request("https://mock.invalid/", { method: "OPTIONS" }));
  assertEquals(res.status, 200);
}));

Deno.test("e2e-provision-users: método GET responde 405", withEnv({}, async () => {
  const handler = await loadHandler();
  const res = await handler(new Request("https://mock.invalid/", { method: "GET" }));
  assertEquals(res.status, 405);
  assertEquals((await res.json()).error, "method_not_allowed");
}));

Deno.test("e2e-provision-users: sin E2E_PROVISION_SECRET responde 500", withEnv({
  E2E_PROVISION_SECRET: undefined,
}, async () => {
  const handler = await loadHandler();
  const res = await handler(new Request("https://mock.invalid/", { method: "POST" }));
  assertEquals(res.status, 500);
  assertEquals((await res.json()).error, "e2e_provision_secret_not_configured");
}));

Deno.test("e2e-provision-users: secreto incorrecto responde 401", withEnv({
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

Deno.test("e2e-provision-users: email fuera de allowlist responde 403", withEnv({
  E2E_PROVISION_SECRET: "secret-123",
  E2E_PROVISION_EMAIL_ALLOWLIST: undefined,
}, async () => {
  const handler = await loadHandler();
  const res = await handler(new Request("https://mock.invalid/", {
    method: "POST",
    headers: { "x-e2e-secret": "secret-123" },
    body: JSON.stringify({ admin: { email: "admin@empresa-real.com" } }),
  }));
  assertEquals(res.status, 403);
  assertEquals((await res.json()).error, "email_not_allowed");
}));

Deno.test("e2e-provision-users: emailAllowlist permite sólo dominios de prueba", () => {
  assertEquals(primerEmailNoPermitido(["qa@e2e.local", "p@test.local"]), null);
  assertEquals(primerEmailNoPermitido(["qa@e2e.local", "ceo@real.com"]), "ceo@real.com");
});
