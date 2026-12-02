import { describe, it, expect } from "vitest";
import { montoVisibleOportunidad, totalesEtapa } from "../criterios";

describe("montoVisibleOportunidad", () => {
  it("usa el valor real de la cotización cuando existe", () => {
    expect(montoVisibleOportunidad({ monto_estimado: 0, valor_real: 42900 })).toBe(42900);
  });
  it("usa el estimado cuando no hay valor real", () => {
    expect(montoVisibleOportunidad({ monto_estimado: 1000, valor_real: null })).toBe(1000);
  });
  it("los totales de columna suman el valor real", () => {
    const t = totalesEtapa([{ monto_estimado: 0, valor_real: 42900, moneda: "MXN", probabilidad: 100 }]);
    expect(t.porMoneda[0]).toMatchObject({ moneda: "MXN" });
    expect(JSON.stringify(t.porMoneda)).toContain("42900");
  });
});
