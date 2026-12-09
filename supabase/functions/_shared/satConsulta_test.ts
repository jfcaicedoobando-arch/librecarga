// @ts-nocheck — Deno runtime.
import { assertEquals, assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { consultarSat, normalizarRfc, SAT_FETCH_TIMEOUT_MS } from "./satConsulta.ts";

Deno.test("normalizarRfc decodifica entidades XML nombradas y numéricas válidas", () => {
  assertEquals(normalizarRfc(" al&amp;0807074l5 "), "AL&0807074L5");
  assertEquals(normalizarRfc("A&#38;B&#x26;C&lt;&gt;&quot;&apos;"), "A&B&C<>\"'");
  assertEquals(normalizarRfc(null), "");
  assertEquals(normalizarRfc(undefined), "");
});

Deno.test("normalizarRfc no lanza RangeError con code points numéricos inválidos", () => {
  assertEquals(normalizarRfc("ABC&#99999999;01"), "ABC&#99999999;01");
  assertEquals(normalizarRfc("ABC&#x110000;01"), "ABC&#X110000;01");
  assertEquals(normalizarRfc("ABC&#55296;01"), "ABC&#55296;01");
  assertEquals(normalizarRfc("ABC&#xD800;&#xDFFF;"), "ABC&#XD800;&#XDFFF;");
  assertEquals(normalizarRfc("ABC&#xFFFFFFFF;"), "ABC&#XFFFFFFFF;");
});

Deno.test("consultarSat mapea AbortError a Error en modo lote y lo propaga si throwOnTimeout=true", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (() =>
    Promise.reject(new DOMException("The signal has been aborted", "AbortError"))) as typeof fetch;
  try {
    const lote = await consultarSat("AAA010101AAA", "BBB010101BBB", 100, "UUID-1");
    assertEquals(lote, { estatus: "Error", raw: `sat_timeout_${SAT_FETCH_TIMEOUT_MS}ms` });

    await assertRejects(
      () => consultarSat("AAA010101AAA", "BBB010101BBB", 100, "UUID-1", { throwOnTimeout: true }),
      DOMException,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
