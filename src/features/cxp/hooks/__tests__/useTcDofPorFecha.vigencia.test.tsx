import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { TcOrigen } from "@/features/cxp/types";
import { createWrapper } from "@/test/utils/queryWrapper";
import { useAutoTcEffect } from "../useNuevaFacturaProveedorForm.tcEffect";
import { useTcDofPorFecha } from "../useTcDofPorFecha";

const consultar = vi.hoisted(() => vi.fn());
vi.mock("@/features/catalogos/services", () => ({ fetchExchangeRates: consultar }));

describe("Vigencia del tipo de cambio en facturas del proveedor", () => {
  it.each(["manual", "cfdi"] as const)("conserva la tasa de origen %s al vencer la espera de consulta", (origen) => {
    vi.useFakeTimers();
    try {
      const estado: { current: TcOrigen } = { current: "vacio" };
      const mutacion = { current: { mutate: vi.fn() } };
      const { rerender } = renderHook((dia: string) => useAutoTcEffect("USD", dia, estado, mutacion),
        { initialProps: "2026-08-20" });
      estado.current = origen;
      act(() => vi.advanceTimersByTime(300));
      expect(mutacion.current.mutate).not.toHaveBeenCalled();
      estado.current = "vacio";
      rerender("2026-08-21");
      act(() => vi.advanceTimersByTime(300));
      expect(mutacion.current.mutate).toHaveBeenCalledWith({ moneda: "USD", fecha: "2026-08-21", silent: true });
    } finally {
      vi.useRealTimers();
    }
  });

  it("ignora la respuesta pendiente si ya cambió la fecha de emisión", async () => {
    let resolver!: (valor: { usdMxn: number }) => void;
    const tasa = new Promise<{ usdMxn: number }>(resolve => { resolver = resolve; });
    const recibido = vi.fn();
    consultar.mockReturnValueOnce(tasa);
    const { result, rerender } = renderHook((emision: string) =>
      useTcDofPorFecha(recibido, { moneda: "USD", emision, tc: "" }, "factura-1"),
    { initialProps: "2026-08-20", wrapper: createWrapper() });
    let solicitud!: Promise<unknown>;
    await act(async () => {
      solicitud = result.current.mutateAsync({ moneda: "USD", fecha: "2026-08-20", silent: true });
    });
    expect(consultar).toHaveBeenCalledWith("2026-08-20");
    rerender("2026-08-21");
    await act(async () => {
      resolver({ usdMxn: 17.0638 });
      await solicitud;
    });
    expect(recibido).not.toHaveBeenCalled();
  });
});