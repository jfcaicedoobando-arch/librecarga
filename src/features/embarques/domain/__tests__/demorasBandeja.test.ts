import { describe, expect, it } from "vitest";
import { aDemoraBandeja, agruparPorEmbarque, avanceDemoras, type DemoraBandeja } from "../demorasBandeja";

const fila = (estado: string, deleted: string | null = null, emb = "e1") =>
  ({ id: `${estado}-${emb}`, autorizacion_estado: estado, deleted_at: deleted, embarque_id: emb, embarques: { expediente: emb.toUpperCase() } });

describe("bandeja de demoras", () => {
  it("cuenta rechazadas aunque estén en papelera, pero ignora pendientes borradas y no_aplica", () => {
    expect(aDemoraBandeja(fila("rechazada", "2026-12-01"), "costo", "D", 1)?.estado).toBe("rechazada");
    expect(aDemoraBandeja(fila("pendiente", "2026-12-01"), "costo", "D", 1)).toBeNull();
    expect(aDemoraBandeja(fila("no_aplica"), "costo", "D", 1)).toBeNull();
  });

  it("calcula el avance como revisadas entre total", () => {
    const ds = ["pendiente", "autorizada", "rechazada", "autorizada"]
      .map((e, i) => aDemoraBandeja({ ...fila(e), id: String(i) }, "venta", "D", 1)) as DemoraBandeja[];
    expect(avanceDemoras(ds)).toEqual({ pendiente: 1, autorizada: 2, rechazada: 1, total: 4, porcentaje: 75 });
    expect(avanceDemoras([]).porcentaje).toBe(0);
  });

  it("agrupa por embarque con los de más pendientes primero", () => {
    const ds = [fila("autorizada", null, "a"), fila("pendiente", null, "b"), fila("pendiente", null, "b")]
      .map((f, i) => aDemoraBandeja({ ...f, id: String(i) }, "costo", "D", 1)) as DemoraBandeja[];
    const g = agruparPorEmbarque(ds);
    expect(g.map((x) => [x.embarqueId, x.pendientes, x.demoras.length])).toEqual([["b", 2, 2], ["a", 0, 1]]);
  });
});
