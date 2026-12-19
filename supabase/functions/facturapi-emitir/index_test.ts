/**
 * 13.117.0 — Smoke estructural + invariantes de seguridad de facturapi-emitir.
 *
 * Esta función timbra CFDIs reales contra Facturapi usando SERVICE_ROLE_KEY.
 * Si se quita el check de Authorization, cualquiera puede consumir cuota SAT
 * y dejar facturas en clientes ajenos. La lógica pura está en `helpers_test.ts`.
 */
import { assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";

const indexSource = await Deno.readTextFile(new URL("./index.ts", import.meta.url));
// v13.303.3: la lógica de load/emit se extrajo a `emitir.ts`. El handler
// (`index.ts`) sólo orquesta; el SDK real vive en `emitir.ts`.
const emitirSource = await Deno.readTextFile(new URL("./emitir.ts", import.meta.url));
const crearSource = await Deno.readTextFile(new URL("./crear.ts", import.meta.url));

Deno.test("facturapi-emitir: rechaza método != POST (405)", () => {
  // GET con body abierto sería un vector de cache poisoning.
  assertStringIncludes(indexSource, '"method_not_allowed"');
  assertStringIncludes(indexSource, '!== "POST"');
});

Deno.test("facturapi-emitir: requiere Authorization header (401 si falta)", () => {
  // Sin esto cualquiera podría timbrar facturas ajenas (delegado a authenticateOrRespond).
  assertStringIncludes(indexSource, "authenticateOrRespond(req, json");
});

Deno.test("facturapi-emitir: valida JWT con authenticateOrRespond (getUser + reintento 503)", () => {
  // Defensa en profundidad: header puede estar pero ser inválido.
  assertStringIncludes(indexSource, "authenticateOrRespond");
});

Deno.test("facturapi-emitir: rechaza factura_id ausente (400)", () => {
  assertStringIncludes(indexSource, '"factura_id_required"');
});

Deno.test("facturapi-emitir: bloquea retimbrado (409 ya_timbrada)", () => {
  // Sin este check, retries duplican CFDIs en Facturapi → dinero perdido en cuota.
  assertStringIncludes(indexSource, '"ya_timbrada"');
  assertStringIncludes(indexSource, "facturapi_id");
});

Deno.test("facturapi-emitir: persistSession=false en el cliente Supabase", () => {
  // Persistir sesión con SERVICE_ROLE sería leak crítico.
  assertStringIncludes(indexSource, "persistSession: false");
});

Deno.test("facturapi-emitir: orden estricto auth → load → resolve key → emitir", () => {
  // Si la llamada a Facturapi ocurre antes del auth check, consumimos cuota
  // pagada por requests no autorizadas. En v13.303.3 la lógica se movió a
  // `emitir.ts`; el handler debe orquestar en este orden exacto. Tras la
  // extracción de `prepararEmision` (lint de complejidad), el orden se verifica
  // por las LLAMADAS del handler, no por la posición de las definiciones.
  const authIdx = indexSource.indexOf("authenticateOrRespond(");
  const preparaIdx = indexSource.indexOf("prepararEmision(supabase,");
  const resolveIdx = indexSource.indexOf("getFacturapiClient(");
  const emitirIdx = indexSource.indexOf("emitirYActualizar(");
  if (authIdx <= 0 || preparaIdx <= authIdx || resolveIdx <= preparaIdx || emitirIdx <= resolveIdx) {
    throw new Error(
      `Orden inválido: getUser=${authIdx} preparar=${preparaIdx} resolve=${resolveIdx} emitir=${emitirIdx}`,
    );
  }
  // Dentro de prepararEmision la factura se carga antes del check de rol.
  const loadIdx = indexSource.indexOf("loadFactura(");
  const rolIdx = indexSource.indexOf("authorizeOrgRole(");
  if (loadIdx <= 0 || rolIdx <= loadIdx) {
    throw new Error(`Orden inválido en prepararEmision: load=${loadIdx} rol=${rolIdx}`);
  }
  // El adaptador de emisión delega en crear.ts; el handler no llama al SDK.
  assertStringIncludes(emitirSource, "createInvoiceInFacturapi(input, payload)");
  assertStringIncludes(crearSource, "facturapi.invoices.create");
});

Deno.test("facturapi-emitir: wrapped en Sentry", () => {
  assertStringIncludes(indexSource, 'wrapEdgeHandler("facturapi-emitir"');
});

Deno.test("facturapi-emitir: resuelve API key por organización vía helper compartido (v13.136.4)", () => {
  // El error explícito missing_facturapi_key / org_facturapi_not_configured vive en _shared/facturapiAuth.ts.
  // Tras la migración al SDK oficial, el index delega en getFacturapiClient
  // (que internamente llama resolveFacturapiKey) en vez de leer FACTURAPI_KEY global directo.
  assertStringIncludes(indexSource, 'from "../_shared/facturapiClient.ts"');
  // La fila puede haberse realineado a la fecha de hoy antes de este punto.
  assertStringIncludes(indexSource, "getFacturapiClient(auth.adminClient, facturaVigente.organization_id)");
  assertStringIncludes(indexSource, "withCors(");
  const authIdx = indexSource.indexOf("authorizeOrgRole(adminClient");
  const timbradaIdx = indexSource.indexOf('return json({ error: "ya_timbrada"');
  if (authIdx <= 0 || timbradaIdx <= authIdx) {
    throw new Error(`authorizeOrgRole debe correr antes de ya_timbrada: auth=${authIdx} timbrada=${timbradaIdx}`);
  }
});
