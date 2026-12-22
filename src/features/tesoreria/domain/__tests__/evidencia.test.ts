import { describe, expect, it } from "vitest";
import { bandeja, propuestas, resto } from "../evidencia";

const base = { fecha: "2026-10-21", referencia: "T-01", concepto: "Logística", importe: -82360 };
const line = { ...base, id: "b1", archivo: "test.csv", saldo: null, ocurrencia: 1, revision: null, vinculos: [] };
const move = { ...base, id: "p1", version: "1", aplicado: 0 };
const review = (filas: unknown[], movimientos: unknown[], cierre: string | null = null) =>
  propuestas(bandeja.parse({ filas, movimientos, cierre, moneda: "MXN" }));
describe("Revisión bancaria sin efecto monetario", () => {
  it("propone la coincidencia única sin aplicarla", () => {
    expect(review([line], [move])[0]).toMatchObject({ estado: "Propuesta", pendiente: 8236000, exacto: move });
    expect(line.vinculos).toEqual([]);
  });
  it("no elige por orden de importación", () => {
    const two = [move, { ...move, id: "p2" }];
    for (const list of [two, [...two].reverse()]) expect(review([line], list)[0].exacto).toBeNull();
    expect(review([line, { ...line, id: "b2" }], [move]).every((x) => !x.exacto)).toBe(true);
  });
  it("excluye pagos parciales y periodos cerrados del lote", () => {
    expect(review([line], [move], base.fecha)[0].exacto).toBeNull();
    const r = review(
      [{ ...line, vinculos: [{ id: "x", movimiento: "p0", importe: 82359.99, motivo: "Orden" }] }],
      [move],
    )[0];
    expect(r.estado).toBe("Parcial");
    expect(resto(r.linea)).toBe(1);
    expect(r.exacto).toBeNull();
  });
  it("una fecha próxima, signo contrario o referencia vacía exige revisión", () => {
    for (const v of [{ referencia: "" }, { importe: 82360 }, { fecha: "2026-10-22" }]) {
      expect(review([line], [{ ...move, ...v }])[0].exacto).toBeNull();
    }
  });
});
