/**
 * Tests de `useAprobarFacturasLote` (Ola B · B4).
 * Verifica el ciclo secuencial y el resumen exitos/fallos.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { createWrapper } from "@/test/utils/queryWrapper";

const aprobarSvc = vi.fn();
const notifySuccess = vi.fn();
const notifyError = vi.fn();
const notifyWarning = vi.fn();

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock("@/lib/ui/appFeedback", () => ({
  notifySuccess: (...a: unknown[]) => notifySuccess(...a),
  notifyError: (...a: unknown[]) => notifyError(...a),
  notifyWarning: (...a: unknown[]) => notifyWarning(...a),
}));
vi.mock("@/features/cxp/services/aprobacionFactura", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/cxp/services/aprobacionFactura")>();
  return {
    ...actual,
    aprobarFacturaProveedor: (...a: unknown[]) => aprobarSvc(...a),
  };
});

import { useAprobarFacturasLote } from "../useAprobarFacturasLote";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("useAprobarFacturasLote", () => {
  it("aprueba todas y agrega éxitos", async () => {
    aprobarSvc.mockResolvedValue({ id: "ok" });
    const { result } = renderHook(() => useAprobarFacturasLote(), { wrapper: createWrapper() });

    let resumen!: Awaited<ReturnType<typeof result.current.aprobar>>;
    await act(async () => {
      resumen = await result.current.aprobar(["a", "b", "c"], { versionesRevisadas: new Map([["a", "v1"], ["b", "v2"], ["c", "v3"]]) });
    });

    expect(aprobarSvc).toHaveBeenCalledTimes(3);
    expect(aprobarSvc).toHaveBeenNthCalledWith(1, "a", true, undefined, "v1");
    expect(aprobarSvc).toHaveBeenNthCalledWith(2, "b", true, undefined, "v2");
    expect(aprobarSvc).toHaveBeenNthCalledWith(3, "c", true, undefined, "v3");
    expect(resumen.exitos).toEqual(["a", "b", "c"]);
    expect(resumen.fallos).toEqual([]);
    expect(notifySuccess).toHaveBeenCalled();
    expect(notifyError).not.toHaveBeenCalled();
  });

  it("agrega fallos sin abortar el lote", async () => {
    aprobarSvc
      .mockResolvedValueOnce({ id: "ok1" })
      .mockRejectedValueOnce(new Error("boom"))
      .mockResolvedValueOnce({ id: "ok2" });
    const { result } = renderHook(() => useAprobarFacturasLote(), { wrapper: createWrapper() });

    let resumen!: Awaited<ReturnType<typeof result.current.aprobar>>;
    await act(async () => {
      resumen = await result.current.aprobar(["a", "b", "c"]);
    });

    expect(resumen.exitos).toEqual(["a", "c"]);
    expect(resumen.fallos).toEqual([{ id: "b", error: "boom" }]);
    expect(notifySuccess).not.toHaveBeenCalled();
    expect(notifyWarning).toHaveBeenCalledWith(undefined, expect.objectContaining({
      method: "CXP_APROBAR_FACTURAS_PARCIAL",
      context: { exitos: 2, fallos: [{ id: "b", error: "boom" }] },
    }));
  });

  it("notifica error cuando todo falla", async () => {
    aprobarSvc.mockRejectedValueOnce(new Error("nope")).mockRejectedValueOnce(new Error("nope"));
    const { result } = renderHook(() => useAprobarFacturasLote(), { wrapper: createWrapper() });

    let resumen!: Awaited<ReturnType<typeof result.current.aprobar>>;
    await act(async () => {
      resumen = await result.current.aprobar(["a", "b"]);
    });

    expect(resumen.exitos).toEqual([]);
    expect(resumen.fallos).toHaveLength(2);
    expect(notifyError).toHaveBeenCalled();
  });

  it("resumen vacío cuando ids está vacío y no invoca el servicio", async () => {
    const { result } = renderHook(() => useAprobarFacturasLote(), { wrapper: createWrapper() });
    let resumen!: Awaited<ReturnType<typeof result.current.aprobar>>;
    await act(async () => {
      resumen = await result.current.aprobar([]);
    });
    expect(aprobarSvc).not.toHaveBeenCalled();
    expect(resumen).toEqual({ exitos: [], fallos: [] });
  });

  it("bloquea ejecución simultánea con guarda síncrona inFlightRef", async () => {
    let resolver!: (v: unknown) => void;
    aprobarSvc.mockReturnValue(new Promise((r) => { resolver = r; }));
    const { result } = renderHook(() => useAprobarFacturasLote(), { wrapper: createWrapper() });

    await act(async () => {
      const p1 = result.current.aprobar(["a"]);
      const p2 = result.current.aprobar(["b"]);
      expect(await p2).toEqual({ exitos: [], fallos: [] });
      resolver({ id: "ok" });
      expect(await p1).toEqual({ exitos: ["a"], fallos: [] });
    });
    expect(aprobarSvc).toHaveBeenCalledTimes(1);
    expect(aprobarSvc).toHaveBeenCalledWith("a", true, undefined, undefined);
  });
});
