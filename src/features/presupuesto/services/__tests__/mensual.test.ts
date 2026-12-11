import { describe, it, expect, vi, beforeEach } from "vitest";
import { createSupabaseMock } from "@/services/__tests__/_supabaseChainMock";

const { mockRef } = vi.hoisted(() => ({
  mockRef: { current: null as ReturnType<typeof createSupabaseMock> | null },
}));

vi.mock("@/integrations/supabase/client", () => ({
  get supabase() { return mockRef.current!.supabase; },
}));

import { fetchPresupuestoMensualAnio, upsertCeldaPresupuesto } from "../mensual";
import { fetchPresupuestoVsReal } from "../vsReal";

describe("presupuesto/mensual", () => {
  beforeEach(() => { mockRef.current = createSupabaseMock(); });

  it("fetchPresupuestoMensualAnio devuelve [] si data null", async () => {
    mockRef.current!.setTableResult("presupuesto_mensual", { data: null, error: null });
    const r = await fetchPresupuestoMensualAnio(2026);
    expect(r).toEqual([]);
  });

  it("fetchPresupuestoMensualAnio propaga error", async () => {
    mockRef.current!.setTableResult("presupuesto_mensual", { data: null, error: new Error("rls") });
    await expect(fetchPresupuestoMensualAnio(2026)).rejects.toThrow("rls");
  });

  it.each([499, 500, 501, 504])("FIN116-003 incluye las %i celdas del año", async (cantidad) => {
    const tabla = "presupuesto_mensual";
    const filas = Array.from({ length: cantidad }, (_, id) => ({ id: String(id) }));
    mockRef.current!.setTableResultOnce(tabla, { data: filas.slice(0, 500), error: null });
    mockRef.current!.setTableResult(tabla, { data: filas.slice(500), error: null });
    await expect(fetchPresupuestoMensualAnio(2026, "empresa")).resolves.toEqual(filas);
    const paginas = mockRef.current!.tableCalls.map(({ ops, opArgs }) => ({
      rango: opArgs[ops.indexOf("range")],
      orden: opArgs[ops.indexOf("order")],
      empresa: opArgs[ops.indexOf("eq")],
    }));
    expect(paginas).toEqual([[0, 499], ...(cantidad >= 500 ? [[500, 999]] : [])].map((rango) => ({
      rango, orden: ["id"], empresa: ["organization_id", "empresa"],
    })));
  });

  it("FIN116-003 propaga un error de la segunda página", async () => {
    const tabla = "presupuesto_mensual";
    mockRef.current!.setTableResultOnce(tabla, { data: Array.from({ length: 500 }, (_, id) => ({ id })), error: null });
    mockRef.current!.setTableResult(tabla, { data: null, error: new Error("sin segunda página") });
    await expect(fetchPresupuestoMensualAnio(2026, "empresa")).rejects.toThrow("sin segunda página");
  });

  it("FIN116-003 incluye la categoría 42 en el comparativo de diciembre", async () => {
    const categorias = Array.from({ length: 42 }, (_, i) => ({ id: "cat-" + i, nombre: "Categoría " + i }));
    const filas = categorias.flatMap(({ id }) =>
      Array.from({ length: 12 }, (_, i) => ({
        categoria_id: id, periodo: `2026-${String(i + 1).padStart(2, "0")}`, monto_mxn: 1000,
      })),
    );
    mockRef.current!.setTableResult("presupuesto_categorias", { data: categorias, error: null });
    mockRef.current!.setTableResultOnce("presupuesto_mensual", { data: filas.slice(0, 500), error: null });
    mockRef.current!.setTableResult("presupuesto_mensual", { data: filas.slice(500), error: null });
    const resultado = await fetchPresupuestoVsReal("2026-12", "empresa");
    expect(resultado.total_presupuesto_mxn).toBe(42_000);
    expect(resultado.filas).toHaveLength(42);
    expect(resultado.filas.every((fila) => fila.presupuesto_capturado)).toBe(true);
  });

  it("upsertCeldaPresupuesto no lanza en éxito", async () => {
    mockRef.current!.setTableResult("presupuesto_mensual", { data: null, error: null });
    await expect(
      upsertCeldaPresupuesto({
        categoria_id: "cat-1",
        periodo: "2026-06",
        monto_mxn: 1500,
        organization_id: "org-1",
        creado_por: "user-1",
      }),
    ).resolves.toBeUndefined();
  });

  it("upsertCeldaPresupuesto propaga error", async () => {
    mockRef.current!.setTableResult("presupuesto_mensual", { data: null, error: new Error("dup") });
    await expect(
      upsertCeldaPresupuesto({
        categoria_id: "c", periodo: "2026-06", monto_mxn: 1, organization_id: "o",
      }),
    ).rejects.toThrow("dup");
  });
});
