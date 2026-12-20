// @ts-nocheck — Deno runtime.
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { compararConfigRemota, secretPorAmbiente } from "../_shared/facturapiWebhookConfig.ts";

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

Deno.test("facturapi-verificar-webhook: OPTIONS preflight rechaza origin no permitido", withEnv(ENV, async () => {
  const handler = await loadHandler();
  const res = await handler(new Request("https://mock.invalid/", {
    method: "OPTIONS",
    headers: { Origin: "https://evil.example" },
  }));
  assertEquals(res.status, 200);
  assertEquals(res.headers.get("Access-Control-Allow-Origin"), "null");
}));

Deno.test("facturapi-verificar-webhook: método GET responde 405", withEnv(ENV, async () => {
  const handler = await loadHandler();
  const res = await handler(new Request("https://mock.invalid/", { method: "GET" }));
  assertEquals(res.status, 405);
  assertEquals((await res.json()).error, "method_not_allowed");
}));

Deno.test("facturapi-verificar-webhook: falta organization_id responde 400", withEnv(ENV, async () => {
  const handler = await loadHandler();
  const res = await handler(new Request("https://mock.invalid/", {
    method: "POST",
    body: JSON.stringify({ ambiente: "sandbox" }),
  }));
  assertEquals(res.status, 400);
  assertEquals((await res.json()).error, "missing_organization_id");
}));

Deno.test("facturapi-verificar-webhook: ambiente inválido responde 400", withEnv(ENV, async () => {
  const handler = await loadHandler();
  const res = await handler(new Request("https://mock.invalid/", {
    method: "POST",
    body: JSON.stringify({ organization_id: "11111111-1111-4111-8111-111111111111", ambiente: "prod" }),
  }));
  assertEquals(res.status, 400);
  assertEquals((await res.json()).error, "ambiente_invalido");
}));

Deno.test("facturapi-verificar-webhook: sin Authorization responde 401", withEnv(ENV, async () => {
  const handler = await loadHandler();
  const res = await handler(new Request("https://mock.invalid/", {
    method: "POST",
    body: JSON.stringify({ organization_id: "11111111-1111-4111-8111-111111111111", ambiente: "sandbox" }),
  }));
  assertEquals(res.status, 401);
  assertEquals((await res.json()).error, "unauthorized");
}));

Deno.test("facturapi-verificar-webhook: secretPorAmbiente y compararConfigRemota aíslan por ambiente", () => {
  const row = {
    webhook_secret_sandbox: "sec-sbx",
    webhook_secret_live: "sec-live",
  };
  assertEquals(secretPorAmbiente(row as never, "sandbox"), "sec-sbx");
  assertEquals(secretPorAmbiente(row as never, "live"), "sec-live");

  const url = "https://mock.supabase.co/functions/v1/facturapi-webhook?org=1";
  const diag = compararConfigRemota({
    ambiente: "sandbox",
    remoto: null,
    secretConfigurado: true,
    secretLegado: false,
    urlEsperada: url,
  });
  assertEquals(diag.estado, "no_encontrado");

  const enabled = compararConfigRemota({
    ambiente: "live",
    urlEsperada: url,
    secretConfigurado: true,
    secretLegado: false,
    remoto: {
      id: "wh_1",
      url,
      enabled_events: ["invoice.status_updated", "invoice.cancellation_status_updated"],
      status: "enabled",
    },
  });
  assertEquals(enabled.estado, "ok");
  assertEquals(enabled.eventosFaltantes, []);

  const wildcard = compararConfigRemota({
    ambiente: "live",
    urlEsperada: url,
    secretConfigurado: true,
    secretLegado: false,
    remoto: { id: "wh_2", url, enabled_events: ["*"], status: "enabled" },
  });
  assertEquals(wildcard.estado, "ok");
  assertEquals(wildcard.eventosFaltantes, []);

  const disabled = compararConfigRemota({
    ambiente: "live",
    urlEsperada: url,
    secretConfigurado: true,
    secretLegado: false,
    remoto: { id: "wh_3", url, enabled_events: ["*"], status: "disabled" },
  });
  assertEquals(disabled.estado, "inactivo");
});
