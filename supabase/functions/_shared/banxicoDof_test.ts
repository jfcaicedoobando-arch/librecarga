/**
 * Regresión: `fetchEurBanxico` en modo `esHoy` no debe tumbar la carga del USD
 * si Banxico falla para EUR (salvo que `signal.aborted` sea true).
 * Run: deno test --no-check supabase/functions/_shared/banxicoDof_test.ts
 */
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { fetchEurBanxico } from "./banxicoDof.ts";

Deno.test("fetchEurBanxico(esHoy=true): devuelve null ante error transitorio sin abort", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = () => Promise.resolve(new Response("error", { status: 503 }));
  try {
    const res = await fetchEurBanxico("tok", undefined, new Date("2026-10-15T12:00:00Z"), true);
    assertEquals(res, null);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

Deno.test("fetchEurBanxico(esHoy=true): relanza cuando signal está abortado", async () => {
  const originalFetch = globalThis.fetch;
  const ctrl = new AbortController();
  globalThis.fetch = () => {
    ctrl.abort();
    return Promise.reject(new DOMException("aborted", "AbortError"));
  };
  try {
    let threw = false;
    try {
      await fetchEurBanxico("tok", ctrl.signal, new Date("2026-10-15T12:00:00Z"), true);
    } catch {
      threw = true;
    }
    assertEquals(threw, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
