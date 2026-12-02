import { describe, expect, it } from "vitest";
import { limpiarConceptoBancario } from "../conceptoBancario";

describe("limpiarConceptoBancario", () => {
  it("oculta UUID crudos en conceptos de tesorería", () => {
    expect(limpiarConceptoBancario("Devolución de anticipo dfcb2dfa-1234-5678-9abc-def012345678")).toBe(
      "Devolución de anticipo",
    );
  });

  it("conserva conceptos normales sin UUID", () => {
    expect(limpiarConceptoBancario("SPEI proveedor ACME REF 9912")).toBe("SPEI proveedor ACME REF 9912");
    expect(limpiarConceptoBancario(null)).toBe("");
  });
});
