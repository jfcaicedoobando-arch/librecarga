import { describe, it, expect } from "vitest";
import { buildEstadoResultados } from "../estadoResultados";
import { sinMovimientosEerr } from "../valuacion";

describe("EERR Round-3 (FIN-H3 & FIN-L13)", () => {
  it("FIN-H3: sinMovimientosEerr devuelve false cuando sólo hay gastosOperativos", () => {
    const res = buildEstadoResultados(
      [{ id: "e1", modo: "Otros", tipo_cambio_usd: null, tipo_cambio_eur: null }],
      [],
      [],
      [{ embarque_id: "e1", concepto: "Renta", monto: 500, moneda: "MXN" }],
    );
    expect(res.ingresos).toHaveLength(0);
    expect(res.costos).toHaveLength(0);
    expect(res.gastosOperativos).toHaveLength(1);
    expect(sinMovimientosEerr(res)).toBe(false);
  });

  it("FIN-H3: sinMovimientosEerr devuelve true cuando no hay ingresos, costos ni gastosOperativos", () => {
    const res = buildEstadoResultados([], [], [], []);
    expect(sinMovimientosEerr(res)).toBe(true);
  });

  it("FIN-L13: acumula subtotales y utilidad con precisión decimal (0.1 + 0.2 === 0.3)", () => {
    const res = buildEstadoResultados(
      [{ id: "e1", modo: "Marítimo", tipo_cambio_usd: null, tipo_cambio_eur: null }],
      [
        { embarque_id: "e1", descripcion: "A", total: 0.1, moneda: "MXN" },
        { embarque_id: "e1", descripcion: "B", total: 0.2, moneda: "MXN" },
      ],
      [{ embarque_id: "e1", concepto: "C", monto: 0.1, moneda: "MXN" }],
      [{ embarque_id: "e1", concepto: "G", monto: 0.1, moneda: "MXN" }],
    );
    expect(res.totalIngresos.total).toBe(0.3);
    expect(res.utilidad.total).toBe(0.2);
    expect(res.utilidadOperativa?.total).toBe(0.1);
  });
});
