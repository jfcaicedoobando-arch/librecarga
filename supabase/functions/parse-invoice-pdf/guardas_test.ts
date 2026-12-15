// @ts-nocheck — Deno runtime.
/**
 * R2 seguridad · P1 (B-3) + v13.823.4 — Pruebas reales de handler HTTP y
 * guardas de `parse-invoice-pdf`: autorización por rol CxP y rate limit
 * fail-closed ANTES de leer multipart/PDF o llamar a Gemini.
 */
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { RL_ORG, RL_USUARIO } from "./guardas.ts";

const SUPABASE_URL = "https://mock.supabase.test";
const ORG_ID = "11111111-1111-4111-8111-111111111111";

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

const jsonRes = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });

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

  const envVars: Record<string, string | undefined> = {
    SUPABASE_URL,
    SUPABASE_ANON_KEY: "anon-key",
    SUPABASE_SERVICE_ROLE_KEY: "service-key",
    LOVABLE_API_KEY: "lovable-ai-key",
    SENTRY_DSN: undefined,
  };
  const prevEnv = new Map<string, string | undefined>();
  for (const [k, v] of Object.entries(envVars)) {
    prevEnv.set(k, Deno.env.get(k));
    if (v === undefined) Deno.env.delete(k);
    else Deno.env.set(k, v);
  }

  globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    return await fetchHandler(url, init);
  };

  try {
    const handler = await loadHandler();
    await fn(handler);
  } finally {
    await new Promise((r) => originalTimeout(r, 0));
    for (const id of intervals) clearInterval(id);
    for (const id of timeouts) clearTimeout(id);
    globalThis.setTimeout = originalTimeout;
    globalThis.setInterval = originalInterval;
    globalThis.fetch = originalFetch;
    for (const [k, v] of prevEnv.entries()) {
      if (v === undefined) Deno.env.delete(k);
      else Deno.env.set(k, v);
    }
  }
}

function pdfMultipartRequest(headersExtra?: Record<string, string>, file?: File): Request {
  const form = new FormData();
  form.append(
    "file",
    file ?? new File([new Uint8Array([0x25, 0x50, 0x44, 0x46])], "invoice.pdf", { type: "application/pdf" }),
  );
  return new Request("https://mock.invalid/", {
    method: "POST",
    headers: {
      Authorization: "Bearer tok",
      "x-organization-id": ORG_ID,
      ...headersExtra,
    },
    body: form,
  });
}

Deno.test("B-3: topes RL_USUARIO y RL_ORG se mantienen configurados", () => {
  assertEquals(RL_USUARIO, { windowSeconds: 3600, max: 20 });
  assertEquals(RL_ORG, { windowSeconds: 3600, max: 100 });
});

Deno.test("parse-invoice-pdf: OPTIONS strict CORS y sin Bearer responde 401", async () => {
  await withMockedRuntime(() => { throw new Error("unexpected fetch"); }, async (handler) => {
    const opt = await handler(new Request("https://mock.invalid/", {
      method: "OPTIONS",
      headers: { Origin: "https://evil.example" },
    }));
    assertEquals(opt.status, 200);
    assertEquals(opt.headers.get("Access-Control-Allow-Origin"), "null");

    const unauth = await handler(new Request("https://mock.invalid/", { method: "POST" }));
    assertEquals(unauth.status, 401);
  });
});

Deno.test("v13.823.4: rol sin permiso CxP rechaza 403 ANTES de leer multipart o llamar Gemini", async () => {
  let geminiCalled = false;
  await withMockedRuntime((url) => {
    if (url.pathname === "/auth/v1/user") return jsonRes({ id: "u-op" });
    if (url.pathname === "/rest/v1/user_roles") return jsonRes([]);
    if (url.pathname === "/rest/v1/organization_members") return jsonRes([{ role: "operador" }]);
    if (url.hostname === "ai.gateway.lovable.dev") {
      geminiCalled = true;
      return jsonRes({});
    }
    throw new Error(`Unexpected fetch: ${url.href}`);
  }, async (handler) => {
    // Incluso enviando content-type inválido (no multipart), la guarda corre antes y devuelve 403.
    const res = await handler(new Request("https://mock.invalid/", {
      method: "POST",
      headers: {
        Authorization: "Bearer tok",
        "x-organization-id": ORG_ID,
        "content-type": "application/json",
      },
      body: "{}",
    }));
    assertEquals(res.status, 403);
    assertEquals(geminiCalled, false);
  });
});

Deno.test("B-3: check_ratelimit error falla cerrado 503 y límite excedido responde 429 sin llamar Gemini", async () => {
  let rlMode: "error" | "limited" = "error";
  let geminiCalled = false;

  await withMockedRuntime((url) => {
    if (url.pathname === "/auth/v1/user") return jsonRes({ id: "u-cxp" });
    if (url.pathname === "/rest/v1/user_roles") return jsonRes([]);
    if (url.pathname === "/rest/v1/organization_members") return jsonRes([{ role: "contador" }]);
    if (url.pathname === "/rest/v1/rpc/check_ratelimit") {
      return rlMode === "error"
        ? jsonRes({ message: "db error" }, 500)
        : jsonRes({ ok: false, retry_after: 120 });
    }
    if (url.hostname === "ai.gateway.lovable.dev") {
      geminiCalled = true;
      return jsonRes({});
    }
    throw new Error(`Unexpected fetch: ${url.href}`);
  }, async (handler) => {
    const r503 = await handler(pdfMultipartRequest());
    assertEquals(r503.status, 503);
    assertEquals((await r503.json()).error, "rate_limit_unavailable");
    assertEquals(geminiCalled, false);

    rlMode = "limited";
    const r429 = await handler(pdfMultipartRequest());
    assertEquals(r429.status, 429);
    assertEquals(r429.headers.get("Retry-After"), "120");
    assertEquals(r429.headers.get("X-RateLimit-Source"), "quota");
    assertEquals(r429.headers.get("Access-Control-Expose-Headers")?.includes("Retry-After"), true);
    assertEquals((await r429.json()).error, "Demasiadas solicitudes de parseo con IA. Intenta más tarde.");
    assertEquals(geminiCalled, false);
  });
});

Deno.test("parse-invoice-pdf: corta por Content-Length > 10MB (413) y rechaza no-PDF (400)", async () => {
  await withMockedRuntime((url) => {
    if (url.pathname === "/auth/v1/user") return jsonRes({ id: "u-cxp" });
    if (url.pathname === "/rest/v1/user_roles") return jsonRes([]);
    if (url.pathname === "/rest/v1/organization_members") return jsonRes([{ role: "contador" }]);
    if (url.pathname === "/rest/v1/rpc/check_ratelimit") return jsonRes({ ok: true });
    throw new Error(`Unexpected fetch: ${url.href}`);
  }, async (handler) => {
    const tooLarge = await handler(new Request("https://mock.invalid/", {
      method: "POST",
      headers: {
        Authorization: "Bearer tok",
        "x-organization-id": ORG_ID,
        "content-type": "multipart/form-data; boundary=----abc",
        "content-length": String(12 * 1024 * 1024),
      },
      body: "",
    }));
    assertEquals(tooLarge.status, 413);
    assertEquals((await tooLarge.json()).error, "El PDF excede 10 MB");

    const notPdf = await handler(pdfMultipartRequest(
      {},
      new File(["hola"], "notas.txt", { type: "text/plain" }),
    ));
    assertEquals(notPdf.status, 400);
    assertEquals((await notPdf.json()).error, "Solo se aceptan archivos PDF");
  });
});

Deno.test("parse-invoice-pdf: flujo completo autorizado extrae PDF con Gemini y mapea al shape CFDI", async () => {
  let geminiCalled = false;
  await withMockedRuntime((url) => {
    if (url.pathname === "/auth/v1/user") return jsonRes({ id: "u-cxp" });
    if (url.pathname === "/rest/v1/user_roles") return jsonRes([]);
    if (url.pathname === "/rest/v1/organization_members") return jsonRes([{ role: "contador" }]);
    if (url.pathname === "/rest/v1/rpc/check_ratelimit") return jsonRes({ ok: true });
    if (url.hostname === "ai.gateway.lovable.dev") {
      geminiCalled = true;
      return jsonRes({
        choices: [{
          message: {
            tool_calls: [{
              function: {
                arguments: JSON.stringify({
                  invoice_number: "INV-2026-01",
                  invoice_number_confidence: "alta",
                  issue_date: "2026-12-01",
                  currency: "USD",
                  exchange_rate_usd: 0,
                  subtotal: 1000,
                  tax_total: 0,
                  retention_total: 0,
                  total: 1000,
                  supplier_name: "HK LS LIMITED",
                  supplier_tax_id: "HK12345",
                  customer_name: "MI EMPRESA",
                  customer_tax_id: "",
                  line_items: [{ description: "Ocean Freight", quantity: 1, unit_price: 1000, amount: 1000, tax: 0 }],
                  categoria_id: "",
                  notas: "Flete marítimo",
                }),
              },
            }],
          },
        }],
      });
    }
    throw new Error(`Unexpected fetch: ${url.href}`);
  }, async (handler) => {
    const res = await handler(pdfMultipartRequest());
    assertEquals(res.status, 200);
    const body = await res.json();
    assertEquals(geminiCalled, true);
    assertEquals(body.cfdi.folio, "INV-2026-01");
    assertEquals(body.cfdi.moneda, "USD");
    assertEquals(body.cfdi.total, 1000);
    assertEquals(body.cfdi.conceptos.length, 1);
  });
});

Deno.test("9Y: comunica la pausa de la IA sin volver a enviar el documento", async () => {
  let calls = 0;
  await withMockedRuntime((url) => {
    if (url.pathname === "/auth/v1/user") return jsonRes({ id: "u-cxp" });
    if (url.pathname === "/rest/v1/user_roles") return jsonRes([]);
    if (url.pathname === "/rest/v1/organization_members") return jsonRes([{ role: "contador" }]);
    if (url.pathname === "/rest/v1/rpc/check_ratelimit") return jsonRes({ ok: true });
    if (url.hostname === "ai.gateway.lovable.dev") {
      calls++;
      return new Response("", { status: 429, headers: { "Retry-After": "175" } });
    }
    throw new Error("Unexpected fetch");
  }, async (handler) => {
    const res = await handler(pdfMultipartRequest());
    assertEquals(res.status, 429);
    assertEquals(res.headers.get("Retry-After"), "175");
    assertEquals(res.headers.get("X-RateLimit-Source"), "provider");
    assertEquals(calls, 1);
  });
});
