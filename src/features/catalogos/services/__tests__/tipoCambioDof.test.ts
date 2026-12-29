/**
 * Tests del servicio de historial Tipo de Cambio DOF.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const orderMock = vi.fn();
const invokeMock = vi.fn();
const rpcMock = vi.fn();
const lteMock = vi.fn(() => ({ order: orderMock }));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    functions: { invoke: (...args: unknown[]) => invokeMock(...args) },
    from: () => ({
      select: () => ({ order: orderMock, lte: lteMock }),
    }),
    rpc: (...args: unknown[]) => rpcMock(...args),
  },
}));

import { fetchHistorialTcDof, fetchTcDofPorFecha, upsertTcDofManual } from "../tipoCambioDof";

describe("tipoCambioDof service", () => {
  beforeEach(() => {
    orderMock.mockReset();
    invokeMock.mockReset();
    rpcMock.mockReset();
  });

  it("devuelve el historial ordenado que entrega la BD", async () => {
    const filas = [{ fecha: "2026-07-29", usd_mxn: 17.4312, eur_mxn: 19.9389, fuente: "banxico_sie", origen: "cron", updated_at: "x" }];
    orderMock.mockReturnValue({ limit: () => Promise.resolve({ data: filas, error: null }) });
    await expect(fetchHistorialTcDof(10)).resolves.toEqual(filas);
  });

  it("devuelve arreglo vacío si la BD no regresa datos", async () => {
    orderMock.mockReturnValue({ limit: () => Promise.resolve({ data: null, error: null }) });
    await expect(fetchHistorialTcDof()).resolves.toEqual([]);
  });

  it("incluye la fecha del pago aunque la publicación haya sido el viernes anterior", async () => {
    const data = [{ fecha: "2026-10-05", usd_mxn: 18.1234, fecha_publicacion_usd: "2026-10-02" }];
    orderMock.mockReturnValue({ limit: () => Promise.resolve({ data, error: null }) });
    await expect(fetchTcDofPorFecha("2026-10-05")).resolves.toMatchObject({
      fecha: "2026-10-05", usdMxn: 18.1234, exacto: true,
    });
    expect(lteMock).toHaveBeenLastCalledWith("fecha", "2026-10-05");
    await fetchHistorialTcDof(1, "2026-10-06");
    expect(lteMock).toHaveBeenLastCalledWith("fecha", "2026-10-06");
  });

  it("los documentos fiscales solicitan el día exacto sin recurrir al registro anterior", async () => {
    const data = { usdMxn: 18.1234, eurMxn: null, fuente: "sidof_158", fechaAplicada: "2026-10-02" };
    invokeMock.mockResolvedValueOnce({ data });
    await expect(fetchTcDofPorFecha("2026-10-05", "fiscal")).resolves.toEqual({
      fecha: "2026-10-05", exacto: true, usdMxn: 18.1234, eurMxn: null,
      publicacionUsd: "2026-10-02", fuente: "sidof_158",
    });
    expect(invokeMock).toHaveBeenCalledWith("exchange-rates", { body: { fecha: "2026-10-05" } });
    expect(orderMock).not.toHaveBeenCalled();
  });

  it("descarta el respaldo para documentos y bloquea fechas futuras", async () => {
    invokeMock.mockResolvedValueOnce({ data: { usdMxn: 17.25, eurMxn: 18.5, es_fallback: true } });
    await expect(fetchTcDofPorFecha("2026-10-05", "fiscal")).resolves.toBeNull();
    await expect(fetchTcDofPorFecha("2999-10-05", "fiscal")).rejects.toThrow("Fecha de aplicación");
    expect(invokeMock).toHaveBeenCalledTimes(1);
  });

  it("acota el límite al rango permitido", async () => {
    const limitSpy = vi.fn().mockResolvedValue({ data: [], error: null });
    orderMock.mockReturnValue({ limit: limitSpy });
    await fetchHistorialTcDof(9999);
    expect(limitSpy).toHaveBeenCalledWith(365);
    await fetchHistorialTcDof(0);
    expect(limitSpy).toHaveBeenLastCalledWith(1);
  });

  it("envía la captura manual a la RPC con EUR opcional", async () => {
    rpcMock.mockResolvedValue({ data: null, error: null });
    await upsertTcDofManual({ fecha: "2026-07-29", usdMxn: 17.5 });
    expect(rpcMock).toHaveBeenCalledWith("tc_dof_upsert_manual", {
      _fecha: "2026-07-29",
      _usd: 17.5,
      _eur: undefined,
    });
  });
});
