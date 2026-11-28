import { renderHook, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { createWrapper } from "@/test/utils/queryWrapper";
import { usePortalDashboardKpis } from "../usePortalDashboardKpis";

const resumen = vi.hoisted(() => vi.fn());
vi.mock("../../services/queries", () => ({ fetchPortalResumenEmbarques: resumen }));

it("usa toda la distribución SQL aunque la lista de recientes sea corta", async () => {
  resumen.mockResolvedValueOnce({
    distribucion: [{ estado: "Confirmado", total: 502 }, { estado: "Arribo", total: 2 }],
    recientes: [{ id: "reciente" }],
    arribos: [{ id: "antiguo" }],
  });
  const { result } = renderHook(() => usePortalDashboardKpis(["cliente"]), { wrapper: createWrapper() });
  await waitFor(() => expect(result.current.data?.total).toBe(504));
  expect(result.current.data?.recientes).toHaveLength(1);
  expect(result.current.data?.arribos).toEqual([{ id: "antiguo" }]);
});
