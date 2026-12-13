import { renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { usePortalEmbarqueDetalleController } from "../usePortalEmbarqueDetalleController";

const portal = vi.hoisted(() => ({ useEmbarque: vi.fn() }));
vi.mock("@/features/portal/hooks/usePortalData", () => ({
  usePortalEmbarque: portal.useEmbarque,
  usePortalEventos: () => ({ data: [] }),
  usePortalDocumentos: () => ({ data: [] }),
}));

it.each([["Cancelado", -1], ["Borrador", -1], ["Confirmado", 0], ["En Tránsito", 1], ["Cerrado", 5]])(
  "muestra el progreso que corresponde al estado %s",
  (estado, indice) => {
    portal.useEmbarque.mockReturnValue({ data: { estado, modo: "Marítimo", tipo: "Importación" } });
    const { result } = renderHook(() => usePortalEmbarqueDetalleController("e1"));
    expect(result.current.currentStepIndex).toBe(indice);
  },
);

it.each(["2026-12-12T06:00:00Z", "2026-12-12T18:00:00Z", "2026-12-13T05:59:00Z"])(
  "OPE-09 usa el día civil de México en %s", (instante) => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(instante));
      const detalle = (eta: string) => ({ data: { estado: "Confirmado", modo: "Aéreo", tipo: "Importación", eta } });
      portal.useEmbarque.mockReturnValue(detalle("2026-12-12"));
      const { result, rerender, unmount } = renderHook(() => usePortalEmbarqueDetalleController("e1"));
      expect(result.current.diasParaEta).toBe(0);
      portal.useEmbarque.mockReturnValue(detalle("2026-12-13"));
      rerender();
      expect(result.current.diasParaEta).toBe(1);
      portal.useEmbarque.mockReturnValue(detalle("2026-12-14"));
      rerender();
      expect(result.current.diasParaEta).toBe(2);
      unmount();
    } finally {
      vi.useRealTimers();
    }
  },
);
