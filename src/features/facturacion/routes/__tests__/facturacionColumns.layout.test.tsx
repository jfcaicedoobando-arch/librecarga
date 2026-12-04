import { describe, expect, it } from "vitest";
import { buildFacturaColumns } from "../facturacionColumns";

describe("facturacionColumns layout Ola 5", () => {
  it("columna # Factura no es sticky ni fuerza ancho estrecho que recorte Cliente", () => {
    const cols = buildFacturaColumns();
    const numero = cols.find((c) => c.id === "numero");
    expect(numero).toBeDefined();
    expect(numero?.meta?.sticky).toBeFalsy();
    expect(numero?.meta?.width).toBe("min-w-[160px]");
  });
});
