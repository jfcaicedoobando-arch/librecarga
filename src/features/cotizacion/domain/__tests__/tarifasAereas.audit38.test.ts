import { describe, expect, it } from "vitest";
import { buildCostosMultimodo } from "../buildCostosMultimodo";
import { buildConceptosFromCostos } from "../cotizacion.conceptos";
import { desajusteCantidadTarifa } from "../costosAutoGenerados";
import type { TarifaMultimodoCosteo } from "../fleteMultimodo";

const tarifa: TarifaMultimodoCosteo = { id: "tar", modo: "Aéreo", moneda: "USD", proveedor: "Agente",
  flete_base: 3.1234, minimo: null, unidad_flete: "kg", tramos: [] };

describe("tarifa aérea a concepto de venta", () => {
  it.each([[0, 31234], [0.15, 35919.10]])("COM-02 aplica margen %s antes del redondeo final", (markup, esperado) => {
    const filas = buildCostosMultimodo({ tarifa, recargos: [], markup, carga: { pesoKg: 10000, volumenM3: 0, viajes: 1 } });
    expect(buildConceptosFromCostos(filas, 0.16).usd[0].total).toBe(esperado);
  });

  it.each(["USD", "MXN"] as const)("COM-03 medio kg mantiene costo real y venta válida en %s", moneda => {
    const filas = buildCostosMultimodo({ tarifa: { ...tarifa, moneda, flete_base: 4 }, recargos: [], markup: 0,
      carga: { pesoKg: 0.5, volumenM3: 0, viajes: 1 } });
    expect(filas[0]).toMatchObject({ cantidad: 0.5, unidad_medida: "kg", costo_unitario: 4 });
    expect(desajusteCantidadTarifa(filas, 1)).toBe(false);
    expect(desajusteCantidadTarifa(filas, 1, true)).toBe(true);
    const venta = buildConceptosFromCostos(filas, 0.16);
    expect((moneda === "USD" ? venta.usd : venta.mxn)[0]).toMatchObject({
      cantidad: 1, precio_unitario: 2, total: 2, descripcion: "Flete aéreo (0.5 kg)", unidad_medida: "embarque",
    });
  });
});
