import { assertEquals, assertThrows } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { invoiceFixture } from "./invoice.fixture.ts";
import { parseInvoiceArguments } from "./invoice-data.ts";
import { mapGeminiToCfdiShape, parseCategoriasJson } from "./extract.ts";

Deno.test("la extracción sólo acepta importes finitos y conceptos completos", () => {
  const invoice = {
    invoice_number: "A", invoice_number_confidence: "alta", issue_date: "2026-12-10", currency: "usd",
    total: 116, tax_total: 16, subtotal: 100, supplier_name: "Demo", notas: "", categoria_id: "",
    line_items: [{ description: "Transporte", amount: 100 }],
  };
  assertEquals(parseInvoiceArguments(JSON.stringify(invoice)).currency, "USD");
  for (const currency of ["", "usd", "EUR", "MXN"]) {
    const parsed = parseInvoiceArguments(JSON.stringify({ ...invoice, currency }));
    const output = mapGeminiToCfdiShape(parsed, []);
    assertEquals(output.cfdi.moneda, currency.toUpperCase() || "USD");
    assertEquals(output.moneda_confianza, currency ? "alta" : "baja");
  }
  for (const invalid of [null, [], {}, { ...invoice, subtotal: "100" }, { ...invoice, currency: "CNY" },
      { ...invoice, line_items: [null] }, { ...invoice, line_items: [{ description: "", amount: "NaN" }] }]) {
    assertThrows(() => parseInvoiceArguments(JSON.stringify(invalid)));
  }
  assertThrows(() => parseInvoiceArguments(JSON.stringify(invoice).replace("116", "1e500")));
  assertEquals(parseCategoriasJson('[null,{},{"id":"a","nombre":"Flete"}]'), [{ id: "a", nombre: "Flete" }]);
});

Deno.test("invoice en USD conserva moneda original, impuestos, emisor y receptor sin inventar folio ni categoría", () => {
  const invoice = {
    ...invoiceFixture, invoice_number: "", invoice_number_confidence: "alta",
    currency: "USD", exchange_rate_usd: 17.815, subtotal: 1000, tax_total: 160, retention_total: 40,
    total: 1120, categoria_id: "ajena",
    line_items: [{ description: "Flete", quantity: 300, unit_price: 3.33, amount: 1000, tax: 160 }],
  };
  const result = mapGeminiToCfdiShape(parseInvoiceArguments(JSON.stringify(invoice)), [{ id: "f", nombre: "Flete" }]);
  assertEquals(result.cfdi.moneda, "USD");
  assertEquals(result.cfdi.tipo_cambio, 17.815);
  assertEquals(result.cfdi.emisor.nombre, invoice.supplier_name);
  assertEquals(result.cfdi.receptor.nombre, invoice.customer_name);
  assertEquals(result.cfdi.folio, "");
  assertEquals(result.folio_confianza, "baja");
  assertEquals(result.ai.categoria_id, null);
  assertEquals(result.cfdi.conceptos[0].importe, 3.333333);
  assertEquals(result.cfdi.iva_trasladado, 160);
  assertEquals(result.cfdi.retenciones, 40);
  assertEquals(result.cfdi.total, 1120);
});
