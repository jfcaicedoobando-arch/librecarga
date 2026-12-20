import { describe, it, expect } from "vitest";
import { calcularTotalesAging, calcularTotalesPorMoneda, type CxcAgingRow } from "../cxcAging";

function row(moneda: string, val: number): CxcAgingRow {
  return {
    cliente_id: "c1",
    cliente_nombre: "ACME",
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

describe("cxcAging Decimal precision (FIN-L13)", () => {
  it("CxC aging evita drift de punto flotante (0.1 + 0.2 === 0.3)", () => {
    const t = calcularTotalesAging([row("MXN", 0.1), row("MXN", 0.2)]);
    expect(t.vigente).toBe(0.3);
    expect(t.total).toBe(0.3);

    const porMoneda = calcularTotalesPorMoneda([row("MXN", 0.1), row("MXN", 0.2), row("USD", 0.1), row("USD", 0.2)]);
    expect(porMoneda.MXN.total).toBe(0.3);
    expect(porMoneda.USD.total).toBe(0.3);
  });
});
