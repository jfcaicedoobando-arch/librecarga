import { describe, expect, it } from "vitest";
import { evaluarCondicionesSAT } from "../useCancelarFacturaController";

describe("evaluarCondicionesSAT — regla SAT 2.7.1.34 multi-moneda", () => {
  it("exenta MXN ≤ $1,000 MXN sin esperar aceptación", () => {
    const cond = evaluarCondicionesSAT({
      fechaEmision: "2020-01-01",
      total: 950,
      moneda: "MXN",
      rfc: "AAA010101AAA",
    });
    expect(cond.montoBajo).toBe(true);
    expect(cond.requiereAceptacion).toBe(false);
  });

  it("no exenta USD 800 sin tipo de cambio (fail-closed)", () => {
    const cond = evaluarCondicionesSAT({
      fechaEmision: "2020-01-01",
      total: 800,
      moneda: "USD",
      tipoCambio: null,
      rfc: "AAA010101AAA",
    });
    expect(cond.montoBajo).toBe(false);
    expect(cond.requiereAceptacion).toBe(true);
  });

  it("no exenta USD 800 con tipo de cambio 20 (16,000 MXN)", () => {
    const cond = evaluarCondicionesSAT({
      fechaEmision: "2020-01-01",
      total: 800,
      moneda: "USD",
      tipoCambio: 20,
      rfc: "AAA010101AAA",
    });
    expect(cond.montoBajo).toBe(false);
    expect(cond.requiereAceptacion).toBe(true);
  });

  it("exenta USD 40 con tipo de cambio 20 (800 MXN ≤ 1,000 MXN)", () => {
    const cond = evaluarCondicionesSAT({
      fechaEmision: "2020-01-01",
      total: 40,
      moneda: "USD",
      tipoCambio: 20,
      rfc: "AAA010101AAA",
    });
    expect(cond.montoBajo).toBe(true);
    expect(cond.requiereAceptacion).toBe(false);
  });

  it("rechaza tipo de cambio <= 1 para USD (tcConfiable fail-closed)", () => {
    const cond = evaluarCondicionesSAT({
      fechaEmision: "2020-01-01",
      total: 40,
      moneda: "USD",
      tipoCambio: 1,
      rfc: "AAA010101AAA",
    });
    expect(cond.montoBajo).toBe(false);
    expect(cond.requiereAceptacion).toBe(true);
  });
});
