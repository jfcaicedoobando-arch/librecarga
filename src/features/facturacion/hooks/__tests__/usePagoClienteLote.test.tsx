/**
 * @vitest-environment jsdom
 *
 * Ola 6 · RG5-5: el cobro en lote debe emitir UN SOLO aviso al usuario,
 * incluso cuando además se timbran REPs (antes salían dos toasts a la vez).
 */
import { clearSessionBrowserState } from "@/lib/auth/clearSessionDrafts";
import { entornoIntentoCobro } from "./entornoIntentoCobro";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import React from "react";

const registrarPagoClienteLote = vi.fn();
const timbrarRepsSecuencial = vi.fn();
const notifySuccess = vi.fn();
const notifyWarning = vi.fn();
const notifyError = vi.fn();

vi.mock("@/features/facturacion/services/pagoClienteLote", () => ({
  registrarPagoClienteLote: (...a: unknown[]) => registrarPagoClienteLote(...a),
  traducirErrorCobroLote: (e: Error) => e.message,
}));
vi.mock("@/features/facturacion/services/repLote", () => ({
  timbrarRepsSecuencial: (...a: unknown[]) => timbrarRepsSecuencial(...a),
  resumenRepLote: (r: { ok: string[]; fallos: unknown[] }) =>
    `REP: ${r.ok.length} timbrados, ${r.fallos.length} con error`,
}));
vi.mock("@/lib/ui/appFeedback", () => ({
  notifySuccess: (...a: unknown[]) => notifySuccess(...a),
  notifyWarning: (...a: unknown[]) => notifyWarning(...a),
  notifyError: (...a: unknown[]) => notifyError(...a),
}));

import { usePagoClienteLote } from "../usePagoClienteLote";

function wrapper(qc: QueryClient) {
  return ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
}

const vars = {
  cliente_id: "cli-1",
  fecha_pago: "2026-08-11",
  importe_recibido: 1000, forma_pago: "03", referencia: "SPEI-QA",
  moneda: "MXN",
  renglones: [
    { factura_id: "f1", monto: 600 },
    { factura_id: "f2", monto: 400 },
  ],
  facturasConRep: ["f1"],
};

function nuevoCliente() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

beforeEach(() => {
  entornoIntentoCobro();
  registrarPagoClienteLote.mockReset();
  timbrarRepsSecuencial.mockReset();
  notifySuccess.mockReset();
  notifyWarning.mockReset();
  notifyError.mockReset();
  registrarPagoClienteLote.mockResolvedValue({
    lote_id: "lote-1", monto_total: 1000,
    pagos: [
      { factura_id: "f1", pago_id: "p1" },
      { factura_id: "f2", pago_id: "p2" },
    ],
  });
});

describe("usePagoClienteLote (RG5-5)", () => {
  it("emite un solo aviso de éxito que incluye el resumen de REP", async () => {
    timbrarRepsSecuencial.mockResolvedValue({ ok: ["p1"], fallos: [] });
    const { result } = renderHook(() => usePagoClienteLote("cli-1"), {
      wrapper: wrapper(nuevoCliente()),
    });

    result.current.mutate(vars as never);

    await waitFor(() => expect(notifySuccess).toHaveBeenCalledTimes(1));
    expect(notifyWarning).not.toHaveBeenCalled();
    expect(notifySuccess.mock.calls[0][1].title).toMatch(/Cobro aplicado a 2 facturas — REP/);
  });

  it("cuando un REP falla emite una sola advertencia (sin toast de éxito)", async () => {
    timbrarRepsSecuencial.mockResolvedValue({
      ok: [],
      fallos: [{ pagoId: "p1", mensaje: "sin certificado" }],
    });
    const { result } = renderHook(() => usePagoClienteLote("cli-1"), {
      wrapper: wrapper(nuevoCliente()),
    });

    result.current.mutate(vars as never);

    await waitFor(() => expect(notifyWarning).toHaveBeenCalledTimes(1));
    expect(notifySuccess).not.toHaveBeenCalled();
    expect(notifyWarning.mock.calls[0][1].description).toMatch(/sin certificado/);
  });

  it("sin facturas PPD no timbra REP y avisa sólo del cobro", async () => {
    const { result } = renderHook(() => usePagoClienteLote("cli-1"), {
      wrapper: wrapper(nuevoCliente()),
    });

    result.current.mutate({ ...vars, facturasConRep: [] } as never);

    await waitFor(() => expect(notifySuccess).toHaveBeenCalledTimes(1));
    expect(timbrarRepsSecuencial).not.toHaveBeenCalled();
    expect(notifySuccess.mock.calls[0][1].title).toBe("Cobro aplicado a 2 facturas");
  });
});

it.each([false, true])("RF-001 y F116-003 recupera un lote sin duplicar el REP, cierre de sesión %s", async (salir) => {
  const qc = nuevoCliente();
  const cartera = ["estado-cuenta", ["cli-1"], null, null, "todas", false];
  qc.setQueryData(cartera, []);
  qc.setQueryData([...cartera, "kpis"], { adeudado_mxn: 1000 });
  registrarPagoClienteLote.mockRejectedValueOnce(new TypeError("Respuesta perdida"));
  const montar = () => renderHook(() => usePagoClienteLote("cli-1"), { wrapper: wrapper(qc) });
  const primero = montar();
  await act(async () => { await expect(primero.result.current.mutateAsync(vars as never)).rejects.toThrow("Recuperar cobro"); });
  primero.unmount();
  if (salir) clearSessionBrowserState();
  const segundo = montar();
  await act(async () => { await segundo.result.current.mutateAsync({ ...vars, request_id: crypto.randomUUID(), renglones: [...vars.renglones].reverse() } as never); });
  const ids = registrarPagoClienteLote.mock.calls.map(([p]) => p.request_id);
  expect(ids[0]).toBeTruthy();
  expect(ids[1]).toBe(ids[0]);
  expect(timbrarRepsSecuencial).not.toHaveBeenCalled();
  expect(notifySuccess.mock.calls[0][1].description).toContain("REP pendientes");
  expect(qc.getQueryState(cartera)?.isInvalidated).toBe(true);
  expect(qc.getQueryState([...cartera, "kpis"])?.isInvalidated).toBe(true);
  qc.clear();
});
