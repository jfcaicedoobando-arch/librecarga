import { assertEquals, assert } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { isValidRfc, isValidZip, validateContext, buildFacturapiPayload, type FacturaContext } from "./helpers.ts";
import { basicAuthHeader } from "../_shared/facturapiAuth.ts";

Deno.test("isValidRfc acepta RFC genérico XAXX010101000", () => {
  assert(isValidRfc("XAXX010101000"));
});

Deno.test("isValidRfc rechaza basura", () => {
  assertEquals(isValidRfc("ABC"), false);
  assertEquals(isValidRfc(null), false);
});

Deno.test("isValidZip exige 5 dígitos", () => {
  assert(isValidZip("01234"));
  assertEquals(isValidZip("123"), false);
});

const baseCtx: FacturaContext = {
  serie: "A",
  forma_pago: "03",
  metodo_pago: "PUE",
  uso_cfdi: "G03",
  moneda: "MXN",
  tipo_cambio: 1,
  receptor: { legal_name: "ACME SA", tax_id: "AAA010101AAA", tax_system: "601", address: { zip: "06600" } },
  conceptos: [{ descripcion: "Flete marítimo", cantidad: 1, precio_unitario: 1000, clave_sat: "78101800", clave_unidad: "E48", unidad: "Servicio", tasa_iva: 0.16 }],
};

Deno.test("validateContext sin errores con datos válidos", () => {
  assertEquals(validateContext(baseCtx).length, 0);
});

Deno.test("validateContext detecta clave SAT faltante", () => {
  const ctx = { ...baseCtx, conceptos: [{ ...baseCtx.conceptos[0], clave_sat: null }] };
  const issues = validateContext(ctx);
  assert(issues.some((i) => i.field.includes("clave_sat")));
});

Deno.test("buildFacturapiPayload omite exchange cuando moneda = MXN", () => {
  const p = buildFacturapiPayload(baseCtx);
  assertEquals(p.exchange, undefined);
  assertEquals(p.series, "A");
  assertEquals(p.items.length, 1);
  assertEquals(p.items[0].product.product_key, "78101800");
});

Deno.test("buildFacturapiPayload incluye exchange con USD", () => {
  const p = buildFacturapiPayload({ ...baseCtx, moneda: "USD", tipo_cambio: 18.5 });
  assertEquals(p.exchange, 18.5);
  assertEquals(p.currency, "USD");
});

Deno.test("buildFacturapiPayload usa factor Exento cuando tipo_iva=exento", () => {
  const ctx: FacturaContext = {
    ...baseCtx,
    conceptos: [{ ...baseCtx.conceptos[0], tipo_iva: "exento", tasa_iva: null }],
  };
  const p = buildFacturapiPayload(ctx);
  assertEquals(p.items[0].product.taxes[0].factor, "Exento");
  assertEquals(p.items[0].product.taxes[0].rate, 0);
});

Deno.test("buildFacturapiPayload usa Tasa rate 0 cuando tipo_iva=tasa_0", () => {
  const ctx: FacturaContext = {
    ...baseCtx,
    conceptos: [{ ...baseCtx.conceptos[0], tipo_iva: "tasa_0", tasa_iva: 0 }],
  };
  const p = buildFacturapiPayload(ctx);
  assertEquals(p.items[0].product.taxes[0].factor, "Tasa");
  assertEquals(p.items[0].product.taxes[0].rate, 0);
});

Deno.test("basicAuthHeader genera Basic con password vacío", () => {
  const h = basicAuthHeader("sk_test_123");
  assertEquals(h, `Basic ${btoa("sk_test_123:")}`);
});

// v13.208.0 — Referencias de embarque: prefijo por concepto + pdf_custom_section.
Deno.test("buildFacturapiPayload prefija la descripción con Exp + BLs", () => {
  const p = buildFacturapiPayload({
    ...baseCtx,
    referencias: { expediente: "ELIMP00195", bl_master: "COSU1", bl_house: "HL2" },
  });
  assertEquals(
    p.items[0].product.description,
    "[Exp. ELIMP00195 · BL/M: COSU1 · BL/H: HL2] Flete marítimo",
  );
  assert(p.pdf_custom_section?.includes("Referencias del embarque"));
});

Deno.test("buildFacturapiPayload sin referencias deja description intacta", () => {
  const p = buildFacturapiPayload(baseCtx);
  assertEquals(p.items[0].product.description, "Flete marítimo");
  assertEquals(p.pdf_custom_section, undefined);
});

Deno.test("buildFacturapiPayload con referencias vacías no altera nada", () => {
  const p = buildFacturapiPayload({
    ...baseCtx,
    referencias: { expediente: null, bl_master: null, bl_house: null },
  });
  assertEquals(p.items[0].product.description, "Flete marítimo");
  assertEquals(p.pdf_custom_section, undefined);
});

// v13.301.34 — Sustitución CFDI: FacturAPI v2 exige el shape agrupado
// `related_documents: [{ relationship, documents: ["<uuid>"] }]`. Enviar
// `{ relationship, uuid }` provoca `"related_documents[0].uuid" is not allowed`.
Deno.test("buildFacturapiPayload arma related_documents con shape v2 (documents[])", () => {
  const uuid = "11111111-2222-3333-4444-555555555555";
  const p = buildFacturapiPayload({ ...baseCtx, sustituye_uuid: uuid });
  assertEquals(p.related_documents, [{ relationship: "04", documents: [uuid] }]);
});

Deno.test("buildFacturapiPayload omite related_documents cuando no hay sustituye_uuid", () => {
  const p = buildFacturapiPayload(baseCtx);
  assertEquals(p.related_documents, undefined);
});

Deno.test("buildFacturapiPayload manda taxability 01 y sin IVA cuando tipo_iva=no_objeto", () => {
  const ctx: FacturaContext = {
    ...baseCtx,
    conceptos: [{ ...baseCtx.conceptos[0], tipo_iva: "no_objeto", tasa_iva: null }],
  };
  const p = buildFacturapiPayload(ctx);
  assertEquals(p.items[0].product.taxability, "01");
  assertEquals(p.items[0].product.taxes.length, 0);
});

Deno.test("no_objeto con retención de ISR: se rechaza y el payload no fabrica impuestos", () => {
  // Regla fiscal vigente: ObjetoImp 01 no lleva nodo de impuestos, así que la
  // combinación con retenciones se corta en `validateContext` (fail-closed) y
  // el payload jamás inventa traslados ni retenciones para ese renglón.
  const ctx: FacturaContext = {
    ...baseCtx,
    conceptos: [{ ...baseCtx.conceptos[0], tipo_iva: "no_objeto", tasa_iva: null, tasa_ret_isr: 0.1 }],
  };
  const issues = validateContext(ctx);
  assert(issues.some((i) => i.field === "conceptos[0].retenciones"));
  const item = buildFacturapiPayload(ctx).items[0];
  assertEquals(item.product.taxes.length, 0);
  assertEquals(item.product.taxability, "01");
});


Deno.test("gravado_16 sigue enviando taxability por default (sin campo)", () => {
  const p = buildFacturapiPayload(baseCtx);
  assertEquals(p.items[0].product.taxability, undefined);
  assertEquals(p.items[0].product.taxes[0].factor, "Tasa");
  assertEquals(p.items[0].product.taxes[0].rate, 0.16);
});

Deno.test("el payload serializado jamás lleva taxability a nivel renglón (sólo en product)", () => {
  const ctx: FacturaContext = {
    ...baseCtx,
    conceptos: [{ ...baseCtx.conceptos[0], tipo_iva: "no_objeto", tasa_iva: null }],
  };
  const serializado = JSON.parse(JSON.stringify(buildFacturapiPayload(ctx)));
  assertEquals("taxability" in serializado.items[0], false);
  assertEquals(serializado.items[0].product.taxability, "01");
});
