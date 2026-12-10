import { render, renderHook, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { createWrapper } from "@/test/utils/queryWrapper";
import { MemoryRouter } from "react-router";
import { PortalProximosArribosCard } from "../../components/dashboard/PortalProximosArribosCard";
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

it("RO-008 usa la ventana mexicana y etiqueta mañana incluso tras medianoche UTC", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-02T04:00:00Z"));
  try {
    const items = [{ id: "e", expediente: "EXP", modo: "Marítimo", eta: "2026-10-02" }];
    resumen.mockResolvedValueOnce({ distribucion: [], recientes: [], arribos: items });
    const { result } = renderHook(() => usePortalDashboardKpis(["cliente"]), { wrapper: createWrapper() });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(resumen).toHaveBeenLastCalledWith(["cliente"], "2026-10-01", "2026-10-15");
    render(<MemoryRouter><PortalProximosArribosCard items={items} /></MemoryRouter>);
    expect(screen.getByText("Mañana")).toBeVisible();
  } finally {
    vi.useRealTimers();
  }
});
