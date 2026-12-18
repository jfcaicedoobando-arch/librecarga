import { describe, expect, it } from "vitest";
import { buildCostosAlmacenaje, NOTA_AUTO_ALMACENAJE } from "./buildCostosAlmacenaje";
import { NOTA_AUTO_TARIFA, reemplazarCostosAutoTarifa } from "./costosAutoGenerados";
import type { FilaCostoLocal } from "../types";

const tarifa = { id: "t1", flete_base: 12, minimo: null, moneda: "MXN", proveedor: "Almacén Uno", unidad: "tarima", periodicidad: "Diaria" as const };

describe("buildCostosAlmacenaje", () => {
  it("cobra días inclusivos por cantidad y aplica margen sugerido", () => {
    const [fila] = buildCostosAlmacenaje({ tarifa, recargos: [], markup: 0.15, dias: 10, cantidad: 3 });
    expect(fila).toMatchObject({ concepto: "Almacenaje · tarima", cantidad: 30, costo_unitario: 12, precio_venta: 13.8, moneda: "MXN", notas: NOTA_AUTO_ALMACENAJE });
  });

  it("separa el ajuste al mínimo y respeta recargos por servicio", () => {
    const filas = buildCostosAlmacenaje({
      tarifa: { ...tarifa, flete_base: 10, minimo: 500 },
      recargos: [{ id: "r1", concepto: "Manipuleo", monto: 100, moneda: "MXN", base: "por_embarque" } as never],
      markup: 0, dias: 2, cantidad: 2,
    });
    expect(filas.map((f) => [f.concepto, f.cantidad, f.costo_unitario])).toEqual([
      ["Almacenaje · tarima", 4, 10], ["Ajuste a mínimo · Almacenaje", 1, 460], ["Manipuleo", 1, 100],
    ]);
  });

  it("conserva la estadía al recalcular la tarifa de transporte", () => {
    const almacenaje = buildCostosAlmacenaje({ tarifa, recargos: [], markup: 0, dias: 2, cantidad: 1 });
    const transporte: FilaCostoLocal = {
      concepto: "Flete terrestre", moneda: "MXN", proveedor: "Transportista", cantidad: 1,
      costo_unitario: 5000, precio_venta: 6000, unidad_medida: "viaje", notas: NOTA_AUTO_TARIFA, costeo_tarifa_id: "transporte",
    };
    const resultado = reemplazarCostosAutoTarifa(almacenaje, [transporte]);
    expect(resultado).toHaveLength(2);
    expect(resultado.some((f) => f.notas === NOTA_AUTO_ALMACENAJE)).toBe(true);
    expect(resultado.some((f) => f.costeo_tarifa_id === "transporte")).toBe(true);
  });
});
