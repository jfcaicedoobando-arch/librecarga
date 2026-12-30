import { describe, it, expect } from "vitest";
import { calcularTotalesAging, calcularTotalesPorMoneda, type CxpAgingRow } from "../cxpAging";

function row(moneda: "MXN" | "USD", val: number): CxpAgingRow {
  return {
    proveedor_id: "p1",
    proveedor_nombre: "PROV",
    moneda,
    saldo_total: val,
    vigente: val,
    d_1_30: 0,
    d_31_60: 0,
    d_61_90: 0,
    mas_90: 0,
    num_facturas: 1,
  };
}

describe("cxpAging Decimal precision (FIN-L13)", () => {
  it("CxP aging evita drift de punto flotante (0.1 + 0.2 === 0.3)", () => {
    const t = calcularTotalesAging([row("MXN", 0.1), row("MXN", 0.2)]);
    expect(t.vigente).toBe(0.3);
    expect(t.total).toBe(0.3);

    const porMoneda = calcularTotalesPorMoneda([row("MXN", 0.1), row("MXN", 0.2), row("USD", 0.1), row("USD", 0.2)]);
    expect(porMoneda.MXN.total).toBe(0.3);
    expect(porMoneda.USD.total).toBe(0.3);
  });

  it("redondea cada suma al final y conserva el saldo del proveedor por moneda", () => {
    const r = { ...row("USD", 0.0049), saldo_total: 0.1249 };
    expect(calcularTotalesPorMoneda([r, r, row("MXN", 2)]).USD).toMatchObject({
      vigente: 0.01, total: 0.25,
    });
  });
});
