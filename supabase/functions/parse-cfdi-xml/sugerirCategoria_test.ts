import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { AI_GATEWAY_MODEL } from "../_shared/aiGateway.ts";
import type { Logger } from "../_shared/logger.ts";
import { sugerirCategoria } from "./sugerirCategoria.ts";

Deno.test("categoría de CFDI usa Hydrogen, valida el catálogo y mantiene el XML al fallar la IA", async () => {
  const original = globalThis.fetch;
  const logs: unknown[] = [];
  const emit = (_message: string, context?: unknown) => { logs.push(context); };
  const log: Logger = { info: emit, warn: emit, error: emit, setUserId: () => {}, finish: () => {} };
  const conceptos = Array.from({ length: 31 }, (_, i) => ({ descripcion: "Concepto-" + i }));
  const categorias = [{ id: "C", nombre: "Transporte" }];
  const leer = () => sugerirCategoria("fake-key", conceptos, categorias, log);
  let status = 200;
  let id: unknown = "C";
  let payload = "";
  let calls = 0;
  try {
    globalThis.fetch = (_url, init) => {
      calls++;
      payload = String(init?.body);
      if (status === 504) throw new DOMException("slow", "AbortError");
      if (status !== 200) return Promise.resolve(new Response("", { status }));
      return Promise.resolve(Response.json({
        model: "gemini-4-hydrogen",
        choices: [{ message: { tool_calls: [{ function: {
          name: "sugerir", arguments: JSON.stringify({ categoria_id: id, notas: "Nota" }),
        } }] } }],
      }));
    };
    assertEquals((await sugerirCategoria("fake-key", conceptos, [], log)).outcome, "skipped");
    assertEquals(calls, 0);
    assertEquals((await leer()).result, { categoria_id: "C", notas: "Nota" });
    assertEquals(JSON.parse(payload).model, AI_GATEWAY_MODEL);
    assertEquals(JSON.parse(payload).tool_choice.function.name, "sugerir");
    assertEquals(payload.includes("Concepto-29"), true);
    assertEquals(payload.includes("Concepto-30"), false);
    assertEquals(JSON.stringify(logs.at(-1)).includes('"model":"gemini-4-hydrogen"'), true);
    id = "fuera-de-catálogo";
    assertEquals((await leer()).result.categoria_id, null);
    id = 5;
    assertEquals((await leer()).outcome, "parse_error");
    for (status of [402, 429, 500, 504]) {
      const { outcome, result } = await leer();
      assertEquals(outcome, status === 504 ? "timeout" : "http_error");
      assertEquals(result.categoria_id, null);
      assertEquals(result.notas.startsWith("Concepto-0"), true);
    }
    assertEquals(JSON.stringify(logs).includes("Concepto-0"), false);
  } finally {
    globalThis.fetch = original;
  }
});
