import { assertEquals, assertThrows } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { parseFacturapiOrg } from "./organization.ts";

Deno.test("no guardar una identidad vacía ni objetos de una respuesta errónea", () => {
  for (const value of [null, {}, [], { id: 9 }, { id: "  " }]) {
    assertThrows(() => parseFacturapiOrg(value));
  }
  assertEquals(parseFacturapiOrg({ id: "org1", name: {}, legal_name: "Demo" }),
    { id: "org1", name: undefined, legal_name: "Demo" });
  assertEquals(parseFacturapiOrg({
    id: "org2",
    legal: { legal_name: "ACME SA", tax_id: "ACM010101AAA" },
    is_production_ready: false,
    pending_steps: [{ type: "certificate", description: "Sube tu CSD" }, "ignorado"],
  }), {
    id: "org2",
    name: undefined,
    legal_name: undefined,
    legal: { legal_name: "ACME SA", tax_id: "ACM010101AAA" },
    is_production_ready: false,
    pending_steps: [{ type: "certificate", description: "Sube tu CSD" }],
  });
});
