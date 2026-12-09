/**
 * Ola 13 · R4EF-04 — invariantes estructurales del timeout SAT (12 s).
 * Run: deno test --no-check supabase/functions/verificar-uuid-sat/index_test.ts
 */
// @ts-nocheck — Deno runtime.
import { assert, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";

const src = await Deno.readTextFile(new URL("./index.ts", import.meta.url));
const sharedSatSrc = await Deno.readTextFile(new URL("../_shared/satConsulta.ts", import.meta.url));

Deno.test("R4EF-04: el fetch SOAP al SAT usa _shared/satConsulta con timeout de 12 s", () => {
  assertStringIncludes(src, "../_shared/satConsulta.ts");
  assertStringIncludes(src, "consultarSat");
  assertStringIncludes(src, "normalizarRfc");
  assertStringIncludes(src, "throwOnTimeout: true");
  assertStringIncludes(sharedSatSrc, "SAT_FETCH_TIMEOUT_MS = 12_000");
  const iFetch = sharedSatSrc.indexOf("fetch(SAT_ENDPOINT");
  const iSignal = sharedSatSrc.indexOf("signal: ctrl.signal", iFetch);
  assert(iSignal > iFetch && iSignal < iFetch + 600, "signal debe estar en las opciones del fetch SAT");
});

Deno.test("auth: verificar-uuid-sat usa authenticateOrRespond y adminClient limpio", () => {
  assertStringIncludes(src, "authenticateOrRespond");
  assertStringIncludes(src, "auth.adminClient");
  assert(!src.includes("auth.getUser("), "no debe hacer auth.getUser manual");
  assert(!src.includes("createClient("), "no debe instanciar clientes manualmente");
});

Deno.test("R4EF-04: timeout del SAT responde 504 sat_timeout, no 502 genérico", () => {
  assertStringIncludes(src, '"sat_timeout"');
  assertStringIncludes(src, "}, 504)");
  assertStringIncludes(src, 'e.name === "TimeoutError"');
});
