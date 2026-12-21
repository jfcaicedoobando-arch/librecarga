import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { createWrapper } from "@/test/utils/queryWrapper";

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  kpiRows: vi.fn(),
  liquidado: vi.fn(),
  calcular: vi.fn(),
}));
vi.mock("@/features/comisiones/services", () => ({
  fetchComisionesDevengadas: mocks.list,
  fetchComisionesKpiRows: mocks.kpiRows,
  fetchLiquidadoMxnPorMes: mocks.liquidado,
  calcularKPIsComisiones: mocks.calcular,
}));

import { useComisionesDevengadas } from "../useComisionesDevengadas";

describe("useComisionesDevengadas · estado de KPIs", () => {
  beforeEach(() => {
    Object.values(mocks).forEach((mock) => mock.mockReset());
    mocks.list.mockResolvedValue([{ id: "comision-visible" }]);
    mocks.calcular.mockReturnValue({ devengado_mes_mxn: 40, pendiente_liquidar_mxn: 40, por_recuperar_mxn: 0 });
  });

  it("conserva la lista pero no inventa KPIs cero si falla su lectura", async () => {
    mocks.kpiRows.mockRejectedValue(new Error("KPI no disponible"));
    mocks.liquidado.mockResolvedValue(0);
    const { result } = renderHook(() => useComisionesDevengadas(), { wrapper: createWrapper() });
    await waitFor(() => expect(result.current.kpisError).toBe(true));
    expect(result.current.isSuccess).toBe(true);
    expect(result.current.data).toEqual([{ id: "comision-visible" }]);
    expect(result.current.kpis).toBeNull();
  });

  it("la opción Todas se omite al consultar el UUID de vendedora", async () => {
    mocks.kpiRows.mockResolvedValue([]);
    mocks.liquidado.mockResolvedValue(0);
    const { result } = renderHook(
      () => useComisionesDevengadas({ vendedora_id: "todas" }),
      { wrapper: createWrapper() },
    );
    await waitFor(() => expect(result.current.kpis).not.toBeNull());
    expect(mocks.liquidado).toHaveBeenCalledWith(undefined, undefined);
  });

  it("no muestra liquidado=0 si falla la consulta de liquidaciones", async () => {
    mocks.kpiRows.mockResolvedValue([]);
    mocks.liquidado.mockRejectedValue(new Error("Liquidaciones no disponibles"));
    const { result } = renderHook(() => useComisionesDevengadas(), { wrapper: createWrapper() });
    await waitFor(() => expect(result.current.kpisError).toBe(true));
    expect(result.current.isSuccess).toBe(true);
    expect(result.current.kpis).toBeNull();
  });

  it("consulta KPIs sin periodo ni estado (conserva vendedora_id) y pasa periodo al cálculo", async () => {
    mocks.kpiRows.mockResolvedValue([{ created_at: "2026-08-10T12:00:00Z", estado: "Devengada", comision_mxn: 40 }]);
    mocks.liquidado.mockResolvedValue(15);
    const { result } = renderHook(
      () => useComisionesDevengadas({ vendedora_id: "v-1", periodo: "2026-08", estado: "Liquidada" }),
      { wrapper: createWrapper() },
    );
    await waitFor(() => expect(result.current.kpis).not.toBeNull());
    expect(mocks.kpiRows).toHaveBeenCalledWith({ vendedora_id: "v-1" });
    expect(mocks.liquidado).toHaveBeenCalledWith("2026-08", "v-1");
    expect(mocks.calcular).toHaveBeenCalledWith(
      [{ created_at: "2026-08-10T12:00:00Z", estado: "Devengada", comision_mxn: 40 }],
      "2026-08",
    );
    expect(result.current.kpis).toEqual({
      devengado_mes_mxn: 40,
      pendiente_liquidar_mxn: 40,
      por_recuperar_mxn: 0,
      liquidado_mes_mxn: 15,
    });
  });
});
