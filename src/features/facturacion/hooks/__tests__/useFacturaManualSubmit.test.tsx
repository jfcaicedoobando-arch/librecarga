import { TimbradoRecuperacionError } from "../../services/timbradoRecuperacion";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";

const mutateMock = vi.hoisted(() => vi.fn());
const validarLimiteMock = vi.hoisted(() => vi.fn());
const registrarExcesoMock = vi.hoisted(() => vi.fn());
const notifyErrorMock = vi.hoisted(() => vi.fn());

vi.mock("@/features/facturacion/hooks/useCrearFacturaManual", () => ({
  useCrearFacturaManual: () => ({ mutate: mutateMock, isPending: false }),
}));

vi.mock("@/features/cliente/hooks/useValidarLimiteCredito", () => ({
  useValidarLimiteCredito: () => validarLimiteMock,
  registrarExcesoCredito: (...args: unknown[]) => registrarExcesoMock(...args),
}));

vi.mock("@/lib/ui/appFeedback", () => ({
  notifyError: (...args: unknown[]) => notifyErrorMock(...args),
}));

import { useFacturaManualSubmit } from "@/features/facturacion/hooks/useFacturaManualSubmit";
import type { CrearFacturaManualInput } from "@/features/facturacion/services/facturaManual";

function baseInput(overrides: Partial<CrearFacturaManualInput> = {}): CrearFacturaManualInput {
  return {
    clienteId: "cli-1",
    clienteNombre: "ACME SA",
    moneda: "MXN",
    tipoCambio: 1,
    tasaIva: 0.16,
    conceptos: [{ descripcion: "Servicio", cantidad: 1, precio_unitario: 1000 }],
    ...overrides,
  } as CrearFacturaManualInput;
}

describe("useFacturaManualSubmit", () => {
  beforeEach(() => {
    mutateMock.mockReset();
    validarLimiteMock.mockReset();
    registrarExcesoMock.mockReset();
    notifyErrorMock.mockReset();
  });

  it("A3 cierra la captura manual guardada para impedir reenvío tras timbrar", async () => {
    const close = vi.fn();
    const { result } = renderHook(() => useFacturaManualSubmit({
      buildInput: () => ({ input: baseInput() }), puedeGuardar: true, puedeTimbrar: true, onSuccess: close,
    }));
    await act(async () => result.current.handleSubmit(true));
    act(() => mutateMock.mock.calls[0][1].onError(new TimbradoRecuperacionError("db_update_failed")));
    expect(close).toHaveBeenCalledOnce();
    expect(mutateMock).toHaveBeenCalledOnce();
  });

  it("useFacturaManualSubmit ignora envío cuando puedeGuardar es falso o timbrar sin permiso", async () => {
    const buildInput = vi.fn(() => ({ input: baseInput() }));
    const { result } = renderHook(() =>
      useFacturaManualSubmit({
        buildInput,
        puedeGuardar: false,
        puedeTimbrar: false,
        onSuccess: vi.fn(),
      }),
    );

    await act(async () => {
      await result.current.handleSubmit(false);
    });
    expect(buildInput).not.toHaveBeenCalled();

    const { result: r2 } = renderHook(() =>
      useFacturaManualSubmit({
        buildInput,
        puedeGuardar: true,
        puedeTimbrar: false,
        onSuccess: vi.fn(),
      }),
    );
    await act(async () => {
      await r2.current.handleSubmit(true);
    });
    expect(buildInput).not.toHaveBeenCalled();
  });

  it("useFacturaManualSubmit notifica error y libera cuando falta tipo de cambio en moneda extranjera", async () => {
    const { result } = renderHook(() =>
      useFacturaManualSubmit({
        buildInput: () => ({ input: baseInput({ moneda: "USD", tipoCambio: 0 }) }),
        puedeGuardar: true,
        puedeTimbrar: true,
        onSuccess: vi.fn(),
      }),
    );

    await act(async () => {
      await result.current.handleSubmit(false);
    });

    expect(notifyErrorMock).toHaveBeenCalledWith(
      undefined,
      expect.objectContaining({ title: "Captura un tipo de cambio válido", method: "FACTURA_MANUAL_TC" }),
    );
    expect(validarLimiteMock).not.toHaveBeenCalled();
    expect(mutateMock).not.toHaveBeenCalled();
    expect(result.current.isPending).toBe(false);
  });

  it("useFacturaManualSubmit ejecuta crear.mutate y dispara onSuccess cuando crédito no rebasa", async () => {
    validarLimiteMock.mockResolvedValue({ rebasa: false });
    const onSuccess = vi.fn();
    mutateMock.mockImplementation((_vars, opts) => {
      opts?.onSuccess?.();
      opts?.onSettled?.();
    });

    const { result } = renderHook(() =>
      useFacturaManualSubmit({
        buildInput: () => ({ input: baseInput() }),
        puedeGuardar: true,
        puedeTimbrar: true,
        onSuccess,
      }),
    );

    await act(async () => {
      await result.current.handleSubmit(true);
    });

    expect(mutateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        timbrarAlGuardar: true,
        input: expect.objectContaining({ clienteId: "cli-1", requestId: expect.any(String) }),
      }),
      expect.any(Object),
    );
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(result.current.isPending).toBe(false);
  });

  it("useFacturaManualSubmit es fail-open si validarLimite lanza error", async () => {
    validarLimiteMock.mockRejectedValue(new Error("RPC caído"));
    mutateMock.mockImplementation((_vars, opts) => {
      opts?.onSettled?.();
    });

    const { result } = renderHook(() =>
      useFacturaManualSubmit({
        buildInput: () => ({ input: baseInput() }),
        puedeGuardar: true,
        puedeTimbrar: true,
        onSuccess: vi.fn(),
      }),
    );

    await act(async () => {
      await result.current.handleSubmit(false);
    });

    expect(mutateMock).toHaveBeenCalledTimes(1);
  });

  it("useFacturaManualSubmit pausa en alerta de crédito y permite confirmar exceso o cancelar", async () => {
    validarLimiteMock.mockResolvedValue({
      rebasa: true,
      totalProyectadoMxn: 25000,
      excedentePotencialMxn: 5000,
      exposicion: { limiteMxn: 20000 },
    });
    registrarExcesoMock.mockResolvedValue(undefined);
    mutateMock.mockImplementation((_vars, opts) => {
      opts?.onSuccess?.();
      opts?.onSettled?.();
    });
    const onSuccess = vi.fn();

    const { result } = renderHook(() =>
      useFacturaManualSubmit({
        buildInput: () => ({ input: baseInput() }),
        puedeGuardar: true,
        puedeTimbrar: true,
        onSuccess,
      }),
    );

    await act(async () => {
      await result.current.handleSubmit(true);
    });

    expect(result.current.creditoAlerta).toMatchObject({ rebasa: true, timbrar: true });
    expect(mutateMock).not.toHaveBeenCalled();

    // Error al registrar exceso conserva la fase de confirmación y notifica
    registrarExcesoMock.mockRejectedValueOnce(new Error("sin permiso"));
    await act(async () => {
      await result.current.onConfirmarExceso();
    });
    expect(notifyErrorMock).toHaveBeenCalledWith(
      undefined,
      expect.objectContaining({ method: "FACTURA_MANUAL_CREDITO" }),
    );
    expect(mutateMock).not.toHaveBeenCalled();

    // Reintento exitoso registra exceso y ejecuta mutación
    await act(async () => {
      await result.current.onConfirmarExceso();
    });
    expect(registrarExcesoMock).toHaveBeenCalledWith(
      expect.objectContaining({
        clienteId: "cli-1",
        totalProyectadoMxn: 25000,
        limiteMxn: 20000,
        excedenteMxn: 5000,
        origen: "factura_manual",
      }),
    );
    expect(mutateMock).toHaveBeenCalledTimes(1);
    expect(onSuccess).toHaveBeenCalledTimes(1);
  });

  it("useFacturaManualSubmit libera bloqueo al cerrar alerta de crédito con setCreditoAlerta(null)", async () => {
    validarLimiteMock.mockResolvedValue({
      rebasa: true,
      totalProyectadoMxn: 15000,
      excedentePotencialMxn: 1000,
      exposicion: { limiteMxn: 14000 },
    });

    const { result } = renderHook(() =>
      useFacturaManualSubmit({
        buildInput: () => ({ input: baseInput() }),
        puedeGuardar: true,
        puedeTimbrar: true,
        onSuccess: vi.fn(),
      }),
    );

    await act(async () => {
      await result.current.handleSubmit(false);
    });
    expect(result.current.creditoAlerta).not.toBeNull();

    act(() => {
      result.current.setCreditoAlerta(null);
    });
    expect(result.current.creditoAlerta).toBeNull();

    // Debe permitir un nuevo submit tras cancelar confirmación
    validarLimiteMock.mockResolvedValueOnce({ rebasa: false });
    await act(async () => {
      await result.current.handleSubmit(false);
    });
    expect(mutateMock).toHaveBeenCalledTimes(1);
  });
});
