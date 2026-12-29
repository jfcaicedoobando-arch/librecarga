import { describe, expect, it } from "vitest";
import { liquidadaPorAjuste } from "../ajusteFactura";

const factura = { estado: "Pagada", saldo: 0, total: 100.12, pagado: 100.12, notas_credito: 0 } as const;
const a = {
  id: "uno", monto_en_moneda_factura: 100.12, es_ajuste: true, es_anticipo_aplicado: false,
  cuenta_bancaria_id: null, lote_id: null, bbva_movimientos: null,
} as const;
const parciales = [{ ...a, monto_en_moneda_factura: 100 }, { ...a, id: "dos", monto_en_moneda_factura: 0.12 }];

describe("Liquidación histórica de CxP", () => {
  it("exige ajustes persistidos que cubran todo el documento en su moneda", () => {
    expect(liquidadaPorAjuste(factura, [a])).toBe(true);
    expect(liquidadaPorAjuste(factura, parciales)).toBe(true);
  });
  it("no etiqueta por inferencia un pago, saldo parcial, anticipo o aplicación mixta", () => {
    expect(liquidadaPorAjuste(factura)).toBe(false);
    expect(liquidadaPorAjuste(factura, [{ ...a, es_ajuste: false }])).toBe(false);
    expect(liquidadaPorAjuste(factura, [{ ...a, es_anticipo_aplicado: true }])).toBe(false);
    expect(liquidadaPorAjuste(factura, [{ ...a, cuenta_bancaria_id: "banco" }])).toBe(false);
    expect(liquidadaPorAjuste(factura, [{ ...a, monto_en_moneda_factura: 20 }])).toBe(false);
    expect(liquidadaPorAjuste({ ...factura, notas_credito: 1 }, [a])).toBe(false);
    expect(liquidadaPorAjuste({ ...factura, saldo: 1 }, [a])).toBe(false);
    expect(liquidadaPorAjuste(factura, [parciales[0], { ...parciales[1], es_ajuste: false }])).toBe(false);
  });
});
