import { assertEquals, assertThrows } from "https://deno.land/std@0.224.0/assert/mod.ts";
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
