import { describe, expect, it } from "vitest";
import { buildCostosAlmacenaje, NOTA_AUTO_ALMACENAJE } from "./buildCostosAlmacenaje";

const tarifa = { id: "t1", flete_base: 12, minimo: null, moneda: "MXN", proveedor: "Almacén Uno", unidad: "tarima", periodicidad: "diaria" };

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
});
