import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import { createWrapper } from "@/test/utils/queryWrapper";

const fetchMonedaMock = vi.hoisted(() => vi.fn());
const alinearMonedaMock = vi.hoisted(() => vi.fn());
const notifyErrorMock = vi.hoisted(() => vi.fn());

vi.mock("@/features/crm/services/monedaOportunidad", () => ({
  fetchMonedaOportunidad: (...args: unknown[]) => fetchMonedaMock(...args),
  alinearMonedaOportunidad: (...args: unknown[]) => alinearMonedaMock(...args),
}));

vi.mock("@/lib/ui/appFeedback", () => ({
  notifyError: (...args: unknown[]) => notifyErrorMock(...args),
}));

import { useAceptarCotizacion } from "@/features/cotizacion/hooks/useAceptarCotizacion";

describe("useAceptarCotizacion", () => {
  beforeEach(() => {
    fetchMonedaMock.mockReset();
    alinearMonedaMock.mockReset();
    notifyErrorMock.mockReset();
  });

  it("useAceptarCotizacion acepta directamente sin consultar CRM cuando no hay oportunidadId", async () => {
    const aplicarEstado = vi.fn().mockResolvedValue(undefined);
    const { result } = renderHook(
      () => useAceptarCotizacion({ oportunidadId: null, monedaCotizacion: "USD", aplicarEstado }),
      { wrapper: createWrapper() },
    );

    act(() => result.current.abrir());
    expect(result.current.open).toBe(true);
    expect(result.current.hayChoqueMoneda).toBe(false);

    await act(async () => {
      await result.current.confirmar();
    });

    expect(fetchMonedaMock).not.toHaveBeenCalled();
    expect(aplicarEstado).toHaveBeenCalledWith("Aceptada");
    expect(result.current.open).toBe(false);
  });

  it("useAceptarCotizacion detecta choque de moneda, alinea la oportunidad y luego acepta", async () => {
    fetchMonedaMock.mockResolvedValue("MXN");
    alinearMonedaMock.mockResolvedValue(true);
    const aplicarEstado = vi.fn().mockResolvedValue(undefined);

    const { result } = renderHook(
      () => useAceptarCotizacion({ oportunidadId: "opp-1", monedaCotizacion: "USD", aplicarEstado }),
      { wrapper: createWrapper() },
    );

    act(() => result.current.abrir());
    await waitFor(() => expect(result.current.hayChoqueMoneda).toBe(true));

    await act(async () => {
      await result.current.confirmar();
    });

    expect(alinearMonedaMock).toHaveBeenCalledWith("opp-1", "USD");
    expect(aplicarEstado).toHaveBeenCalledWith("Aceptada");
    expect(result.current.open).toBe(false);
  });

  it("useAceptarCotizacion aborta aceptación y notifica error si alinearMonedaOportunidad lanza o retorna false", async () => {
    fetchMonedaMock.mockResolvedValue("MXN");
    alinearMonedaMock.mockRejectedValueOnce(new Error("sin permiso CRM"));
    const aplicarEstado = vi.fn();

    const { result } = renderHook(
      () => useAceptarCotizacion({ oportunidadId: "opp-2", monedaCotizacion: "USD", aplicarEstado }),
      { wrapper: createWrapper() },
    );

    act(() => result.current.abrir());
    await waitFor(() => expect(result.current.hayChoqueMoneda).toBe(true));

    await act(async () => {
      await result.current.confirmar();
    });
    expect(notifyErrorMock).toHaveBeenCalledWith(
      undefined,
      expect.objectContaining({ method: "ACEPTAR_COTIZACION_ALINEAR_MONEDA" }),
    );
    expect(aplicarEstado).not.toHaveBeenCalled();
    expect(result.current.open).toBe(true);

    // Cuando retorna false (oportunidad borrada / sin acceso)
    notifyErrorMock.mockReset();
    alinearMonedaMock.mockResolvedValueOnce(false);
    await act(async () => {
      await result.current.confirmar();
    });
    expect(notifyErrorMock).toHaveBeenCalledWith(
      undefined,
      expect.objectContaining({ title: "No pudimos actualizar la moneda de la oportunidad" }),
    );
    expect(aplicarEstado).not.toHaveBeenCalled();
  });

  it("useAceptarCotizacion bloquea confirmar cuando la moneda de la oportunidad no pudo verificarse", async () => {
    fetchMonedaMock.mockRejectedValue(new Error("red caída"));
    const aplicarEstado = vi.fn();

    const { result } = renderHook(
      () => useAceptarCotizacion({ oportunidadId: "opp-3", monedaCotizacion: "USD", aplicarEstado }),
      { wrapper: createWrapper() },
    );

    act(() => result.current.abrir());
    await waitFor(() => expect(result.current.monedaNoVerificada).toBe(true));

    await act(async () => {
      await result.current.confirmar();
    });
    expect(aplicarEstado).not.toHaveBeenCalled();
  });
});
