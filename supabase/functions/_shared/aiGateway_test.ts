import { assert, assertEquals, assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { AI_GATEWAY_MODEL, AI_GATEWAY_URL, callAiGateway } from "./aiGateway.ts";

const input = { apiKey: "test-credential", payload: { model: "client-value" }, timeoutMs: 1000 };
const message = { content: "contenido privado de prueba" };
const ok = (model: string) => Response.json({
  model, choices: [{ finish_reason: "stop", message }], usage: { total_tokens: 47, credits: 0.1 },
});

Deno.test("fija Hydrogen en servidor, identifica modelo real y mide sin registrar documentos ni credenciales", async () => {
  const original = globalThis.fetch;
  const logs: unknown[] = [];
  const emit = (_msg: string, ctx?: unknown) => { logs.push(ctx); };
  const log = { info: emit, warn: emit };
  try {
    globalThis.fetch = (url, init) => {
      assertEquals(url, AI_GATEWAY_URL);
      assertEquals(JSON.parse(String(init?.body)).model, "google/gemini-4-hydrogen");
      assertEquals(init?.redirect, "error");
      return Promise.resolve(ok("gemini-4-hydrogen"));
    };
    const result = await callAiGateway({ ...input, log });
    assertEquals((await result.json()).choices[0].message, message);
    assertEquals(logs.length, 1);
    const raw = JSON.stringify(logs);
    assert(!raw.includes(message.content) && !raw.includes(input.apiKey));
    assert(raw.includes('"model":"gemini-4-hydrogen"') && raw.includes("latency_ms"));
    assert(raw.includes('"total_tokens":47') && raw.includes('"credits":0.1'));
  } finally {
    globalThis.fetch = original;
  }
});

Deno.test("model_unreported conserva por separado el modelo solicitado y la falta de identificación", async () => {
  const original = globalThis.fetch;
  const avisos: unknown[] = [];
  try {
    globalThis.fetch = () => Promise.resolve(Response.json({ choices: [{ finish_reason: "stop", message }] }));
    const res = await callAiGateway({ ...input, log: {
      info: () => { throw new Error("No debe atribuir la respuesta al modelo solicitado"); },
      warn: (_msg, datos) => { avisos.push(datos); },
    } });
    assertEquals(res.status, 200);
    assertEquals((await res.json()).model, undefined);
    const [ctx] = avisos as { payload: Record<string, unknown> }[];
    assertEquals(ctx.payload.outcome, "model_unreported");
    assertEquals(ctx.payload.requested_model, AI_GATEWAY_MODEL);
    assertEquals(ctx.payload.model, null);
    assert(!JSON.stringify(avisos).includes(message.content));
  } finally {
    globalThis.fetch = original;
  }
});

Deno.test("la reversión se limita a una función y rechaza valores no autorizados sin enviar datos", async () => {
  const original = globalThis.fetch;
  const key = "LC_AI_PARSE_CSF_MODEL";
  const saved = Deno.env.get(key);
  const models: string[] = [];
  try {
    globalThis.fetch = (_url, init) => {
      const model = JSON.parse(String(init?.body)).model;
      models.push(model);
      return Promise.resolve(ok(model));
    };
    Deno.env.set(key, "google/gemini-3.8-flash");
    await callAiGateway({ ...input, operation: "parse-csf" });
    await callAiGateway({ ...input, operation: "parse-invoice-pdf" });
    await callAiGateway(input);
    Deno.env.set(key, "otro-modelo");
    await assertRejects(() => callAiGateway({ ...input, operation: "parse-csf" }));
    assertEquals(models, ["google/gemini-3.8-flash", AI_GATEWAY_MODEL, AI_GATEWAY_MODEL]);
  } finally {
    globalThis.fetch = original;
    if (saved === undefined) Deno.env.delete(key);
    else Deno.env.set(key, saved);
  }
});

Deno.test("mantiene el límite durante la lectura del cuerpo y cancela el stream lento", async () => {
  const original = globalThis.fetch;
  let aborted = false;
  try {
    globalThis.fetch = (_url, init) => Promise.resolve(new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"choices":'));
        init?.signal?.addEventListener("abort", () => {
          aborted = true;
          controller.error(init.signal?.reason);
        }, { once: true });
      },
    })));
    const err = await assertRejects(() => callAiGateway({ ...input, timeoutMs: 5 }), DOMException);
    assertEquals(err.name, "AbortError");
    assert(aborted);
  } finally {
    globalThis.fetch = original;
  }
});

Deno.test("sin reintentos ni filtración de cuerpos de error, cambios de modelo, truncamientos o tool ajeno", async () => {
  const original = globalThis.fetch;
  let calls = 0;
  const examples = [
    new Response("documento privado", { status: 402 }),
    new Response("documento privado", { status: 429, headers: { "Retry-After": "210" } }),
    new Response('{"choices":'),
    ok("google/gemini-3.8-flash"),
    Response.json({ choices: [{ finish_reason: "length", message }] }),
    Response.json({ choices: [{ message: { tool_calls: [{ function: { name: "otra", arguments: "{}" } }] } }] }),
    Response.json({ choices: [] }),
  ];
  try {
    for (const response of examples) {
      globalThis.fetch = () => {
        calls++;
        return Promise.resolve(response);
      };
      const result = await callAiGateway({ ...input, payload: { tool_choice: { function: { name: "extraer" } } } });
      assertEquals(result.status, response.ok ? 502 : response.status);
      assertEquals(await result.text(), "");
      if (response.status === 429) assertEquals(result.headers.get("Retry-After"), "210");
    }
    assertEquals(calls, examples.length);
  } finally {
    globalThis.fetch = original;
  }
});
