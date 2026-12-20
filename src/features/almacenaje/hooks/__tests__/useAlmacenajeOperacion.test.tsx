import { act, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { queryKeys } from "@/lib/query";
import { createWrapper } from "@/test/utils/queryWrapper";
import { useAlmacenajeMutaciones } from "../useAlmacenajeOperacion";

const mock = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("@/services/__tests__/_supabaseChainMock");
  return createSupabaseMock();
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: mock.supabase }));
vi.mock("@/lib/ui/appFeedback", () => ({ notifySuccess: vi.fn(), notifyError: vi.fn() }));

beforeEach(() => mock.resetResults());

it("reutiliza el intento de ingreso tras un fallo y lo renueva tras confirmar", async () => {
  const { result } = renderHook(() => useAlmacenajeMutaciones("e-1"), { wrapper: createWrapper() });
  const datos = { servicioId: "s-1", fecha: "2026-11-01" };
  const fn = "almacenaje_confirmar_ingreso";
  mock.setRpcResult(fn, { data: null, error: new Error("sin acuse") });
  await act(async () => {
    await expect(result.current.ingreso.mutateAsync(datos)).rejects.toThrow("sin acuse");
    mock.setRpcResult(fn, { data: {}, error: null });
    await result.current.ingreso.mutateAsync(datos);
    await result.current.ingreso.mutateAsync(datos);
  });
  expect(mock.rpcCalls[0]).toEqual({
    fn, args: { p_servicio_id: "s-1", p_fecha: datos.fecha, p_request_id: expect.any(String) },
  });
  expect(mock.rpcCalls[1]).toEqual(mock.rpcCalls[0]);
  expect(mock.rpcCalls[2].args).not.toEqual(mock.rpcCalls[0].args);
});

it("distingue la fecha confirmada de un rechazo sin fecha real y propaga el error", async () => {
  const { result } = renderHook(() => useAlmacenajeMutaciones("e-1"), { wrapper: createWrapper() });
  const fn = "almacenaje_resolver_salida";
  await act(async () => {
    await result.current.salida.mutateAsync({ salidaId: "r1", decision: "rechazada", fechaReal: null, motivo: "Sin stock" });
    mock.setRpcResult(fn, { data: null, error: new Error("fecha inválida") });
    await expect(result.current.salida.mutateAsync({
      salidaId: "r2", decision: "confirmada", fechaReal: "2026-10-10", motivo: "",
    })).rejects.toThrow("fecha inválida");
  });
  expect(mock.rpcCalls).toEqual([
    { fn, args: { p_salida_id: "r1", p_decision: "rechazada", p_fecha_real: null, p_motivo: "Sin stock" } },
    { fn, args: { p_salida_id: "r2", p_decision: "confirmada", p_fecha_real: "2026-10-10", p_motivo: "" } },
  ]);
});

it("conserva el identificador de cargos al reintentar el mismo servicio e invalida cachés de embarque", async () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const spy = vi.spyOn(qc, "invalidateQueries");
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  const { result } = renderHook(() => useAlmacenajeMutaciones("e-2"), { wrapper });
  const fn = "almacenaje_confirmar_cargos";
  mock.setRpcResult(fn, { data: null, error: new Error("error temporal") });
  await act(async () => {
    await expect(result.current.cargos.mutateAsync("s-2")).rejects.toThrow("error temporal");
    mock.setRpcResult(fn, { data: {}, error: null });
    await result.current.cargos.mutateAsync("s-2");
  });
  expect(mock.rpcCalls[0]).toEqual({ fn, args: { p_servicio_id: "s-2", p_request_id: expect.any(String) } });
  expect(mock.rpcCalls[1]).toEqual(mock.rpcCalls[0]);
  expect(spy).toHaveBeenCalledWith({ queryKey: queryKeys.embarques.conceptosCosto("e-2") });
  expect(spy).toHaveBeenCalledWith({ queryKey: queryKeys.embarques.conceptosVenta("e-2") });
  expect(spy).toHaveBeenCalledWith({ queryKey: queryKeys.embarques.full("e-2") });
  expect(spy).toHaveBeenCalledWith({ queryKey: queryKeys.embarques.reconciliacion("e-2") });
  expect(spy).toHaveBeenCalledWith({ queryKey: queryKeys.embarques.reconciliacion3cRoot("e-2") });
  expect(spy).toHaveBeenCalledWith({ queryKey: queryKeys.embarques.alertasResumenRoot });
});
