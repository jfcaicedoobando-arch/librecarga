import { describe, it, expect } from "vitest";
import { ajustarSaldoFiscalNC } from "@/features/facturacion/utils/ajustarSaldoFiscalNC";
import { calcularTotalesNC } from "@/features/facturacion/utils/notaCreditoTotales";
import type { ConceptoNotaCredito } from "@/features/facturacion/services/notasCredito";

function concepto(overrides: Partial<ConceptoNotaCredito> = {}): ConceptoNotaCredito {
  return {
    descripcion: "Flete marítimo",
    cantidad: 1,
    precio_unitario: 100,
    tasa_iva: 0.16,
    tipo_iva: "gravado_16",
    tasa_ret_isr: 0,
    tasa_ret_iva: 0,
    ...overrides,
  };
}

describe("ajustarSaldoFiscalNC", () => {
  it("ajustarSaldoFiscalNC devuelve las mismas líneas cuando el total ya cuadra exactamente con el saldo", () => {
    const lineas = [concepto({ precio_unitario: 100 })]; // total = 116.00
    const res = ajustarSaldoFiscalNC(116, lineas);
    expect(res).toBe(lineas);
  });

  it("ajustarSaldoFiscalNC devuelve null si el saldo no es un entero seguro en centavos", () => {
    const lineas = [concepto()];
    expect(ajustarSaldoFiscalNC(1e20, lineas)).toBeNull();
  });

  it("ajustarSaldoFiscalNC devuelve null cuando una línea tiene factor total <= 0", () => {
    const lineas = [concepto({ cantidad: 0, precio_unitario: 100 })];
    expect(ajustarSaldoFiscalNC(100, lineas)).toBeNull();
  });

  it("ajustarSaldoFiscalNC ajusta una sola línea para igualar el saldo objetivo", () => {
    const lineas = [concepto({ precio_unitario: 100, tasa_iva: 0, tipo_iva: "tasa_0" })];
    const res = ajustarSaldoFiscalNC(100.03, lineas);
    expect(res).not.toBeNull();
    expect(calcularTotalesNC(res!, false).total).toBe(100.03);
    expect(res![0]!.precio_unitario).toBe(100.03);
  });

  it("ajustarSaldoFiscalNC combina ajustes entre dos líneas cuando una sola no puede cuadrar el centavo", () => {
    // Dos líneas gravadas al 16%: 116 + 116 = 232.00; objetivo 232.01 requiere ajustar ambas
    // (una línea al 16% salta 1.16 por peso o ~0.0116 por centavo; combinar dos líneas alcanza centavos intermedios).
    const lineas = [
      concepto({ descripcion: "A", precio_unitario: 100, tasa_iva: 0.16, tipo_iva: "gravado_16" }),
      concepto({ descripcion: "B", precio_unitario: 100, tasa_iva: 0.16, tipo_iva: "gravado_16" }),
    ];
    const res = ajustarSaldoFiscalNC(232.01, lineas, false);
    expect(res).not.toBeNull();
    expect(calcularTotalesNC(res!, false).total).toBe(232.01);
  });

  it("ajustarSaldoFiscalNC cuadra en modo agrupado probando milésimas", () => {
    const lineas = [
      concepto({ descripcion: "A", precio_unitario: 100, tasa_iva: 0.16, tipo_iva: "gravado_16" }),
      concepto({ descripcion: "B", precio_unitario: 50, tasa_iva: 0.16, tipo_iva: "gravado_16" }),
    ];
    // Total actual = 174.00; pedimos 174.01 agrupado
    const res = ajustarSaldoFiscalNC(174.01, lineas, true);
    expect(res).not.toBeNull();
    expect(calcularTotalesNC(res!, true).total).toBe(174.01);
  });

  it("ajustarSaldoFiscalNC devuelve null si no existe combinación exacta sin aproximar", () => {
    // Una sola línea con cantidad 100 y tasa 0%: cada 0.01 en precio_unitario mueve 1.00 entero,
    // por lo que 10000.01 es inalcanzable con una sola línea no agrupada.
    const lineas = [concepto({ cantidad: 100, precio_unitario: 100, tasa_iva: 0, tipo_iva: "tasa_0" })];
    expect(ajustarSaldoFiscalNC(10000.01, lineas, false)).toBeNull();
  });
});
