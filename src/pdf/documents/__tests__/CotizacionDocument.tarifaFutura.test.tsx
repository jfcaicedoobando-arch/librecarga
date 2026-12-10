import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import { CotizacionDocument } from "../CotizacionDocument";
import { makeCotizacionRow } from "@/test/fixtures/cotizacionFactory";

describe("CotizacionDocument — tarifa futura y operación estimada", () => {
  it("imprime el inicio de la tarifa y la fecha estimada de operación", () => {
    const c = makeCotizacionRow({ fecha_estimada_operacion: "2027-01-15" } as never);
    const text = render(<CotizacionDocument cotizacion={c} inicioTarifa="2027-01-01" />).container.textContent ?? "";
    expect(text).toContain("Tarifa válida desde");
    expect(text).toContain("01/01/2027");
    expect(text).toContain("Operación estimada");
    expect(text).toContain("15/01/2027");
  });

  it("sin tarifa futura ni fecha estimada no imprime esas etiquetas", () => {
    const c = makeCotizacionRow({ fecha_estimada_operacion: null } as never);
    const text = render(<CotizacionDocument cotizacion={c} inicioTarifa={null} />).container.textContent ?? "";
    expect(text).not.toContain("Tarifa válida desde");
    expect(text).not.toContain("Operación estimada");
  });
});
