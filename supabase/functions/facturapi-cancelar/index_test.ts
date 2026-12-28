/**
 * 13.116.0 — Smoke estructural + invariantes de seguridad.
 * Lógica pura ya está cubierta en `helpers_test.ts`.
 */
import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import * as helpers from "./helpers.ts";

const indexSource = await Deno.readTextFile(new URL("./index.ts", import.meta.url));
const cancelacionSource = await Deno.readTextFile(new URL("./cancelacion.ts", import.meta.url));
const terminalesSource = await Deno.readTextFile(new URL("./terminales.ts", import.meta.url));
const bundleSource = indexSource + "\n" + cancelacionSource + "\n" + terminalesSource;

Deno.test("helpers exporta la API consumida por index.ts", () => {
  assert(typeof helpers.validateCancelacionInput === "function");
  assert(typeof helpers.buildCancelQuery === "function");
  assert(helpers.MOTIVOS_VALIDOS instanceof Set);
});

Deno.test("facturapi-cancelar: requiere Authorization header (401 si falta)", () => {
  // Sin esto cualquiera podría cancelar CFDIs ajenos (delegado a authenticateOrRespond).
  assertStringIncludes(indexSource, "authenticateOrRespond(req, json)");
});

Deno.test("facturapi-cancelar: usa authenticateOrRespond (getUser + reintento 503) para validar JWT", () => {
  // Defensa en profundidad además del header presence.
  assertStringIncludes(indexSource, "authenticateOrRespond");
});

Deno.test("facturapi-cancelar: registra fallo en bitacora_actividad si Facturapi rechaza", () => {
  // Auditoría: cancelaciones fallidas deben quedar trazadas.
  assertStringIncludes(bundleSource, "facturapi_cancelar_failed");
  assertStringIncludes(bundleSource, "facturapi_cancelada");
});

Deno.test("facturapi-cancelar: el cierre (estado + motivo) se delega a la RPC compartida", () => {
  // Desde la migración a `cerrar_cancelacion_factura_facturapi`, terminales.ts
  // ya NO arma el patch estado/motivo/cancelado_en a mano: invoca la RPC
  // pasándole el motivo, y ésta decide Cancelada/Sustituida.
  assertStringIncludes(terminalesSource, "cerrar_cancelacion_factura_facturapi");
  const rpcIdx = terminalesSource.indexOf("cerrar_cancelacion_factura_facturapi");
  const bloque = terminalesSource.slice(rpcIdx, rpcIdx + 300);
  assertStringIncludes(bloque, "p_motivo: ctx.motivo");
});


Deno.test("facturapi-cancelar: rechaza factura sin facturapi_id (409 no_timbrada)", () => {
  const comando = Deno.readTextFileSync(new URL("./ejecutarCancelacionFactura.ts", import.meta.url));
  assertStringIncludes(indexSource, "return withCors(await ejecutarCancelacionFactura(");
  assertStringIncludes(indexSource, "auth.adminClient");
  assertStringIncludes(comando, '"no_timbrada"');
});

Deno.test("facturapi-cancelar: substitution acepta facturapi_id o UUID SAT y acuses usan timeout + guards", () => {
  const comando = Deno.readTextFileSync(new URL("./ejecutarCancelacionFactura.ts", import.meta.url));
  const acuseXml = Deno.readTextFileSync(new URL("../_shared/descargarAcuse.ts", import.meta.url));
  const acusePdf = Deno.readTextFileSync(new URL("./descargarAcusePdf.ts", import.meta.url));
  const acuseHandlers = Deno.readTextFileSync(new URL("./acuseHandlers.ts", import.meta.url));

  assertStringIncludes(comando, "const substitution = sustituyeFacturapiId ?? sustituye_uuid;");
  assertStringIncludes(comando, "if (substitution) cancelPayload.substitution = substitution;");
  assertStringIncludes(cancelacionSource, 'withFacturapiTimeout(');
  assertStringIncludes(cancelacionSource, 'exigirInvoices(facturapi, "retrieve").retrieve(sustitutaFacturapiId)');
  assertStringIncludes(acuseXml, "AbortSignal.timeout(12_000)");
  assertStringIncludes(acusePdf, "AbortSignal.timeout(12_000)");
  assertStringIncludes(acuseHandlers, '"Access-Control-Expose-Headers": "Content-Disposition"');
  assertStringIncludes(acuseHandlers, 'startsWith("PENDING:")');
  assertStringIncludes(acuseHandlers, "deleted_at");
  assertStringIncludes(acuseHandlers, "ambiente");
});
