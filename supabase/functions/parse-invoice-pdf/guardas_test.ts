// @ts-nocheck — Deno runtime.
/**
 * R2 seguridad · P1 (B-3) + v13.823.4 — Pruebas reales de handler HTTP y
 * guardas de `parse-invoice-pdf`: autorización por rol CxP y rate limit
 * fail-closed ANTES de leer multipart/PDF o llamar a Gemini.
 */
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { AI_GATEWAY_MODEL } from "../_shared/aiGateway.ts";
import { invoiceFixture } from "./invoice.fixture.ts";
import { RL_ORG, RL_USUARIO } from "./guardas.ts";

import { ORG_ID, jsonRes, pdfMultipartRequest, withMockedRuntime } from "./runtime.fixture.ts";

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
  await withMockedRuntime((url, init) => {
    if (url.pathname === "/auth/v1/user") return jsonRes({ id: "u-cxp" });
    if (url.pathname === "/rest/v1/user_roles") return jsonRes([]);
    if (url.pathname === "/rest/v1/organization_members") return jsonRes([{ role: "contador" }]);
    if (url.pathname === "/rest/v1/rpc/check_ratelimit") return jsonRes({ ok: true });
    if (url.hostname === "ai.gateway.lovable.dev") {
      geminiCalled = true;
      const body = JSON.parse(String(init?.body));
      assertEquals(body.model, AI_GATEWAY_MODEL);
      assertEquals(body.tool_choice.function.name, "extract_invoice");
      return jsonRes({
        model: AI_GATEWAY_MODEL,
        choices: [{
          message: {
            tool_calls: [{
              function: {
                name: "extract_invoice",
                arguments: JSON.stringify(invoiceFixture),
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

Deno.test("invoice: rechaza errores y respuestas truncadas sin exhibir datos de la factura", async () => {
  let status = 200;
  const logs: string[] = [];
  await withMockedRuntime((url, init) => {
    if (url.pathname === "/auth/v1/user") return jsonRes({ id: "u-cxp" });
    if (url.pathname === "/rest/v1/user_roles") return jsonRes([]);
    if (url.pathname === "/rest/v1/organization_members") return jsonRes([{ role: "contador" }]);
    if (url.pathname === "/rest/v1/rpc/check_ratelimit") return jsonRes({ ok: true });
    if (url.pathname === "/rest/v1/app_logs") {
      logs.push(String(init?.body));
      return jsonRes([]);
    }
    if (url.hostname === "ai.gateway.lovable.dev") {
      if (status === 504) throw new DOMException("slow", "AbortError");
      return new Response('{"message":"datos privados de prueba"', { status });
    }
    throw new Error("Petición no simulada");
  }, async (handler) => {
    for (status of [200, 402, 500, 504]) {
      const response = await handler(pdfMultipartRequest());
      assertEquals(response.status, [200, 500].includes(status) ? 502 : status);
      assertEquals((await response.text()).includes("datos privados"), false);
    }
    assertEquals(logs.join("").includes("datos privados"), false);
  });
});
