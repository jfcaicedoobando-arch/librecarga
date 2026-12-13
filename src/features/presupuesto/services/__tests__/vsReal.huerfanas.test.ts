/**
 * Fase 3 — gasto real con categoría inactiva/eliminada NO debe desaparecer.
 * Debe aparecer en fila sintética "Sin categoría / inactivas".
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const mock = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("@/services/__tests__/_supabaseChainMock");
  return createSupabaseMock();
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: mock.supabase }));

// Sólo devuelve "Fletes" — cualquier gasto con otra categoría es huérfano.
vi.mock("../categorias", () => ({
  fetchCategorias: vi.fn().mockResolvedValue([{ id: "cat-fletes", nombre: "Fletes" }]),
}));
vi.mock("../mensual", () => ({
  fetchPresupuestoMensualAnio: vi.fn().mockResolvedValue([]),
}));

import { fetchPresupuestoMensualAnio } from "../mensual";
import { fetchPresupuestoVsReal } from "../vsReal";

describe("fetchPresupuestoVsReal — categorías huérfanas (Fase 3)", () => {
  beforeEach(() => {
    mock.tableCalls.length = 0;
    mock.setTableResult("liquidaciones_comision", { data: [], error: null });
  });

  it("gasto con categoría inactiva se recupera en fila '__huerfanas__'", async () => {
    mock.setTableResult("proveedor_facturas", {
      data: [
        { categoria_presupuesto_id: "cat-inactiva", subtotal: 1234, moneda: "MXN", tipo_cambio_usd: null, fecha_emision: "2026-06-01" },
        { categoria_presupuesto_id: "cat-fletes", subtotal: 500, moneda: "MXN", tipo_cambio_usd: null, fecha_emision: "2026-06-05" },
      ],
      error: null,
    });
    const res = await fetchPresupuestoVsReal("2026-06", "org-1");
    const huerfanas = res.filas.find((f) => f.categoria_id === "__huerfanas__");
    expect(huerfanas).toBeDefined();
    expect(huerfanas!.real_mxn).toBe(1234);
    expect(res.total_real_mxn).toBe(1734);
  });

  it.each([80, 0])("COM-05 conserva presupuesto histórico de categoría inactiva con gasto %i", async (gasto) => {
    vi.mocked(fetchPresupuestoMensualAnio).mockResolvedValueOnce([{ id: "p", categoria_id: "inactiva",
      organization_id: "org-1", periodo: "2026-06", monto_mxn: 100 } as Awaited<ReturnType<typeof fetchPresupuestoMensualAnio>>[number]]);
    mock.setTableResult("proveedor_facturas", { data: gasto ? [{ categoria_presupuesto_id: "inactiva", subtotal: gasto, moneda: "MXN" }] : [], error: null });
    const res = await fetchPresupuestoVsReal("2026-06", "org-1");
    expect(res).toMatchObject({ total_presupuesto_mxn: 100, total_real_mxn: gasto, variacion_neta_mxn: gasto - 100 });
    expect(res.filas.find(f => f.categoria_id === "__huerfanas__")).toMatchObject({ presupuesto_capturado: true, cumplimiento_pct: gasto });
  });

  it("sin huérfanos NO agrega la fila sintética", async () => {
    mock.setTableResult("proveedor_facturas", {
      data: [
        { categoria_presupuesto_id: "cat-fletes", subtotal: 500, moneda: "MXN", tipo_cambio_usd: null, fecha_emision: "2026-06-05" },
      ],
      error: null,
    });
    const res = await fetchPresupuestoVsReal("2026-06", "org-1");
    expect(res.filas.find((f) => f.categoria_id === "__huerfanas__")).toBeUndefined();
  });
});
