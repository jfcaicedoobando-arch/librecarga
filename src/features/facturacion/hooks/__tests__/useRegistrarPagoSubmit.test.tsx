import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const notifySuccess = vi.fn();
const notifyError = vi.fn();
const notifyWarning = vi.fn();
const notifyInfo = vi.fn();
const emitirRep = vi.fn();
const mutateAsync = vi.fn();
const registrarActividadMutate = vi.fn();

vi.mock("@/lib/ui/appFeedback", () => ({
  notifySuccess: (...a: unknown[]) => notifySuccess(...a),
  notifyError: (...a: unknown[]) => notifyError(...a),
  notifyWarning: (...a: unknown[]) => notifyWarning(...a),
  notifyInfo: (...a: unknown[]) => notifyInfo(...a),
}));
class RepYaTimbradoErrorMock extends Error {
  readonly code = "ya_timbrado_rep";
  constructor(message: string, readonly claimPendiente = false) { super(message); }
}
vi.mock("@/features/facturacion/services/repFacturapi", () => ({
  emitirRep: (...a: unknown[]) => emitirRep(...a),
  esRepYaTimbrado: (e: unknown) => e instanceof RepYaTimbradoErrorMock,
}));
vi.mock("@/features/facturacion/hooks", () => ({
  useRegistrarPagoFactura: () => ({ mutateAsync, isPending: false }),
}));
vi.mock("@/hooks/shared", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));
vi.mock("@/features/auditoria", () => ({ useRegistrarActividad: () => ({ mutate: registrarActividadMutate }) }));
vi.mock("@/lib/formatters", () => ({
  formatCurrency: (n: number, m: string) => `${m} ${n}`,
}));

import { useRegistrarPagoSubmit } from "../useRegistrarPagoSubmit";
import { TimbradoRecuperacionError } from "../../services/timbradoRecuperacion";

const invalidateSpy = vi.fn();
let qc: QueryClient;
function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}
beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.invalidateQueries = ((args: unknown) => {
    invalidateSpy(args);
    return Promise.resolve();
  }) as QueryClient["invalidateQueries"];
});

const baseArgs = {
  facturaId: "fac-1",
  facturaNumero: "F-001",
  fecha: "2026-01-15",
  monto: 1000,
  moneda: "MXN" as const,
  tipoCambio: 1,
  montoAplicado: 1000,
  formaPago: "03",
  referencia: "ref",
  notas: "",
  esPpdTimbrada: false,
};

beforeEach(() => {
  notifySuccess.mockReset();
  notifyError.mockReset();
  notifyWarning.mockReset();
  notifyInfo.mockReset();
  invalidateSpy.mockReset();
  emitirRep.mockReset();
  mutateAsync.mockReset();
  registrarActividadMutate.mockReset();
});

describe("useRegistrarPagoSubmit", () => {
  it("PUE: registra pago sin duplicar el evento canónico del servicio", async () => {
    mutateAsync.mockResolvedValue({ pagoId: "pago-1", movimientoBancario: "no_aplica" });
    const onSuccess = vi.fn();
    const { result } = renderHook(() => useRegistrarPagoSubmit(onSuccess), { wrapper });

    await act(async () => {
      await result.current.submit(baseArgs);
    });

    expect(mutateAsync).toHaveBeenCalledWith(expect.objectContaining({
      factura_id: "fac-1",
      monto: 1000,
      moneda: "MXN",
      forma_pago: "03",
    }));
    expect(registrarActividadMutate).not.toHaveBeenCalled();
    expect(notifySuccess).toHaveBeenCalledWith(undefined, { title: "Pago registrado" });
    expect(emitirRep).not.toHaveBeenCalled();
    expect(onSuccess).toHaveBeenCalledTimes(1);
  });

  it("PPD timbrada: emite REP exitosamente y muestra dos toasts de éxito", async () => {
    mutateAsync.mockResolvedValue({ pagoId: "pago-2", movimientoBancario: "no_aplica" });
    emitirRep.mockResolvedValue(undefined);
    const onSuccess = vi.fn();
    const { result } = renderHook(() => useRegistrarPagoSubmit(onSuccess), { wrapper });

    await act(async () => {
      await result.current.submit({ ...baseArgs, esPpdTimbrada: true });
    });

    expect(emitirRep).toHaveBeenCalledWith("pago-2");
    expect(notifySuccess).toHaveBeenCalledTimes(2);
    expect(notifySuccess).toHaveBeenNthCalledWith(2, undefined, expect.objectContaining({ title: "REP timbrado" }));
    expect(onSuccess).toHaveBeenCalled();
    expect(result.current.timbrandoRep).toBe(false);
  });

  it("PPD timbrada: si emitirRep falla, notifica error de REP pero sigue llamando onSuccess", async () => {
    mutateAsync.mockResolvedValue({ pagoId: "pago-3", movimientoBancario: "no_aplica" });
    emitirRep.mockRejectedValue(new Error("SAT down"));
    const onSuccess = vi.fn();
    const { result } = renderHook(() => useRegistrarPagoSubmit(onSuccess), { wrapper });

    await act(async () => {
      await result.current.submit({ ...baseArgs, esPpdTimbrada: true });
    });

    expect(notifyError).toHaveBeenCalledWith(undefined, expect.objectContaining({
      title: "Pago registrado, pero el REP falló",
      description: expect.stringContaining("SAT down"),
    }));
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(result.current.timbrandoRep).toBe(false);
  });

  it("PPD timbrada sin pagoId: no intenta timbrar REP", async () => {
    mutateAsync.mockResolvedValue({ pagoId: null, movimientoBancario: "no_aplica" });
    const onSuccess = vi.fn();
    const { result } = renderHook(() => useRegistrarPagoSubmit(onSuccess), { wrapper });

    await act(async () => {
      await result.current.submit({ ...baseArgs, esPpdTimbrada: true });
    });

    expect(emitirRep).not.toHaveBeenCalled();
    expect(onSuccess).toHaveBeenCalled();
  });

  it("error al registrar pago: no duplica notifyError y NO llama onSuccess ni actividad", async () => {
    mutateAsync.mockRejectedValue(new Error("Saldo inválido"));
    const onSuccess = vi.fn();
    const { result } = renderHook(() => useRegistrarPagoSubmit(onSuccess), { wrapper });

    await act(async () => {
      await result.current.submit(baseArgs);
    });

    expect(notifyError).not.toHaveBeenCalled();
    expect(registrarActividadMutate).not.toHaveBeenCalled();
    expect(onSuccess).not.toHaveBeenCalled();
    expect(emitirRep).not.toHaveBeenCalled();
  });

  it("expone timbrandoRep=true mientras emitirRep está en vuelo", async () => {
    mutateAsync.mockResolvedValue({ pagoId: "pago-4", movimientoBancario: "no_aplica" });
    let resolveRep: () => void = () => {};
    emitirRep.mockImplementation(() => new Promise<void>((r) => { resolveRep = r; }));
    const { result } = renderHook(() => useRegistrarPagoSubmit(vi.fn()), { wrapper });

    let submitPromise!: Promise<void>;
    await act(async () => {
      submitPromise = result.current.submit({ ...baseArgs, esPpdTimbrada: true });
      await Promise.resolve();
    });

    await waitFor(() => expect(result.current.timbrandoRep).toBe(true));
    await act(async () => {
      resolveRep();
      await submitPromise;
    });
    expect(result.current.timbrandoRep).toBe(false);
  });

  it("PPD timbrada: tras el auto-REP invalida el historial de pagos (el botón Timbrar REP debe desaparecer)", async () => {
    mutateAsync.mockResolvedValue({ pagoId: "pago-9", movimientoBancario: "no_aplica" });
    emitirRep.mockResolvedValue(undefined);
    const onSuccess = vi.fn();
    const { result } = renderHook(() => useRegistrarPagoSubmit(onSuccess), { wrapper });

    await act(async () => {
      await result.current.submit({ ...baseArgs, esPpdTimbrada: true });
    });

    const claves = invalidateSpy.mock.calls.map((c) => JSON.stringify(c[0]));
    expect(claves.some((k) => k.includes("pagos_factura") && k.includes("fac-1"))).toBe(true);
    expect(claves.some((k) => k.includes("rep_pendientes"))).toBe(true);
  });

  it("PPD timbrada: si el pago ya tenía REP, avisa en tono informativo y refresca", async () => {
    mutateAsync.mockResolvedValue({ pagoId: "pago-10", movimientoBancario: "no_aplica" });
    emitirRep.mockRejectedValue(new RepYaTimbradoErrorMock("Este pago ya tiene REP timbrado."));
    const onSuccess = vi.fn();
    const { result } = renderHook(() => useRegistrarPagoSubmit(onSuccess), { wrapper });

    await act(async () => {
      await result.current.submit({ ...baseArgs, esPpdTimbrada: true });
    });

    expect(notifyInfo).toHaveBeenCalledWith(undefined, expect.objectContaining({
      title: "Este pago ya tenía su REP timbrado",
    }));
    expect(notifyError).not.toHaveBeenCalled();
    expect(invalidateSpy).toHaveBeenCalled();
  });

  it("B4 conserva el cobro y envía a verificar el REP si falló su guardado", async () => {
    const error = new TimbradoRecuperacionError("db_update_failed", "55P03", "rep");
    mutateAsync.mockResolvedValue({ pagoId: "pago-b4", movimientoBancario: "no_aplica" });
    emitirRep.mockRejectedValue(error);
    const onSuccess = vi.fn();
    const { result } = renderHook(() => useRegistrarPagoSubmit(onSuccess), { wrapper });

    await act(async () => { await result.current.submit({ ...baseArgs, esPpdTimbrada: true }); });

    expect(emitirRep).toHaveBeenCalledExactlyOnceWith("pago-b4");
    expect(notifySuccess).toHaveBeenCalledExactlyOnceWith(undefined, { title: "Pago registrado" });
    expect(notifyError).toHaveBeenCalledExactlyOnceWith(undefined, expect.objectContaining({
      title: "Pago registrado · REP por verificar",
      description: expect.stringContaining("Verificar y recuperar"),
      error,
      context: { facturaId: "fac-1", pagoId: "pago-b4" },
    }));
    expect(notifyError.mock.calls[0]?.[1].description).not.toMatch(/puedes reintentar/i);
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["pagos_factura", "fac-1"] });
    expect(onSuccess).toHaveBeenCalledOnce();
    expect(result.current.timbrandoRep).toBe(false);
  });

  it("PPD con una reserva vigente muestra recuperación sin declarar timbrado", async () => {
    mutateAsync.mockResolvedValue({ pagoId: "pago-reserva", movimientoBancario: "no_aplica" });
    emitirRep.mockRejectedValue(new RepYaTimbradoErrorMock("Reserva pendiente", true));
    const { result } = renderHook(() => useRegistrarPagoSubmit(vi.fn()), { wrapper });

    await act(async () => { await result.current.submit({ ...baseArgs, esPpdTimbrada: true }); });

    expect(emitirRep).toHaveBeenCalledExactlyOnceWith("pago-reserva");
    expect(notifyInfo).toHaveBeenCalledExactlyOnceWith(undefined, expect.objectContaining({
      title: "Pago registrado · REP por verificar",
      description: expect.stringContaining("Verificar y recuperar"),
    }));
    expect(notifyError).not.toHaveBeenCalled();
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["pagos_factura", "fac-1"] });
  });
});

describe("AUD88/91: submit no persiste un cobro fiscalmente inválido", () => {
  it.each(["99", "", "77"])("PPD forma %s no llama registro ni emisor", async (formaPago) => {
    const onSuccess = vi.fn();
    const { result } = renderHook(() => useRegistrarPagoSubmit(onSuccess), { wrapper });
    await act(async () => { await result.current.submit({ ...baseArgs, esPpdTimbrada: true, formaPago }); });
    expect(mutateAsync).not.toHaveBeenCalled();
    expect(emitirRep).not.toHaveBeenCalled();
    expect(onSuccess).not.toHaveBeenCalled();
    expect(notifyError).toHaveBeenCalled();
  });
  it("USD no acepta neutral 1 como valuación", async () => {
    const { result } = renderHook(() => useRegistrarPagoSubmit(vi.fn()), { wrapper });
    await act(async () => { await result.current.submit({ ...baseArgs, moneda: "USD", tipoCambio: 1 }); });
    expect(mutateAsync).not.toHaveBeenCalled();
    expect(emitirRep).not.toHaveBeenCalled();
  });
  it("USD 1 registra TC18.1903 sin multiplicar la aplicación", async () => {
    mutateAsync.mockResolvedValue({ pagoId: "pago-usd", movimientoBancario: "no_aplica" });
    const { result } = renderHook(() => useRegistrarPagoSubmit(vi.fn()), { wrapper });
    await act(async () => { await result.current.submit({ ...baseArgs, moneda: "USD", monto: 1, montoAplicado: 1, tipoCambio: 18.1903 }); });
    expect(mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ monto: 1, monto_aplicado_factura: 1, tipo_cambio: 18.1903 }));
  });
});

it("RF-001 un pago recuperado y confirmado no vuelve a pedir el timbrado del REP", async () => {
  mutateAsync.mockResolvedValue({ pagoId: "p1", movimientoBancario: "creado", recuperado: true });
  const cierre = vi.fn();
  const { result } = renderHook(() => useRegistrarPagoSubmit(cierre), { wrapper });
  await act(async () => { await result.current.submit({ ...baseArgs, esPpdTimbrada: true }); });
  expect(emitirRep).not.toHaveBeenCalled();
  expect(notifyInfo.mock.calls[0][1].description).toContain("REP pendientes");
  expect(cierre).toHaveBeenCalledOnce();
});
