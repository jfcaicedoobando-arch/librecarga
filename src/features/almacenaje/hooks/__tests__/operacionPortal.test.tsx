import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { createWrapper } from "@/test/utils/queryWrapper";
import { TabAlmacenajeEmbarque } from "../../components/TabAlmacenajeEmbarque";
import { usePortalAlmacenajes, useSolicitarSalidaAlmacenaje } from "../usePortalAlmacenaje";

const mock = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("@/services/__tests__/_supabaseChainMock");
  return createSupabaseMock();
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: mock.supabase }));
vi.mock("@/lib/ui/appFeedback", () => ({ notifySuccess: vi.fn(), notifyError: vi.fn() }));

beforeEach(() => {
  mock.resetResults();
  mock.setTableResult("almacenaje_salidas", { data: [{
    id: "sol", estado: "solicitada", fecha_solicitada: "2026-12-06",
  }], error: null });
  mock.setRpcResult("almacenaje_calcular_cargos", { data: null, error: new Error("LC_ALMACEN_FECHAS_INCOMPLETAS") });
});

function mostrar(fecha: string | null) {
  mock.setTableResult("almacenaje_servicios", { data: {
    id: "serv", fecha_ingreso_real: fecha, fecha_salida_estimada: "2026-12-02", cantidad_unidades: 1, unidad_cobro: "Tarima",
  }, error: null });
  render(<TabAlmacenajeEmbarque embarqueId="emb" />, { wrapper: createWrapper() });
}

it("distingue ingreso pendiente y permite registrar la fecha aunque falte el cálculo", async () => {
  mostrar(null);
  expect(await screen.findByText("Ingreso pendiente")).toBeVisible();
  expect(screen.queryByText("En almacén")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Confirmar ingreso" })).toBeEnabled();
  expect(screen.getByRole("button", { name: /Confirmar salida del/ })).toBeDisabled();
});

it("permite resolver la salida cuando el ingreso real rebasa la salida estimada", async () => {
  mostrar("2026-12-05");
  expect(await screen.findByText("En almacén")).toBeVisible();
  expect(screen.getByText(/cálculo de cargos está pendiente/)).toBeVisible();
  expect(screen.queryByRole("button", { name: "Confirmar cargos" })).not.toBeInTheDocument();
  const inputFecha = screen.getByLabelText("Fecha real de salida");
  fireEvent.change(inputFecha, { target: { value: "06/12/2026" } });
  fireEvent.blur(inputFecha);
  fireEvent.click(screen.getByRole("button", { name: /Confirmar salida del/ }));
  await waitFor(() => expect(mock.rpcCalls).toContainEqual({ fn: "almacenaje_resolver_salida", args: {
    p_salida_id: "sol", p_decision: "confirmada", p_fecha_real: "2026-12-06", p_motivo: "",
  } }));
});

it("mantiene visibles otros errores de cálculo", async () => {
  mock.setRpcResult("almacenaje_calcular_cargos", { data: null, error: new Error("Error técnico") });
  mostrar(null);
  expect(await screen.findByText("No pudimos cargar el almacenaje")).toBeVisible();
});

it("una solicitud actualiza una sola vez el listado y el detalle abiertos", async () => {
  mock.setRpcResult("portal_almacenajes", { data: [], error: null });
  const { result } = renderHook(() => ({
    detalle: usePortalAlmacenajes("serv"), lista: usePortalAlmacenajes(), salida: useSolicitarSalidaAlmacenaje("serv"),
  }), { wrapper: createWrapper() });
  await waitFor(() => expect(result.current.detalle.isSuccess && result.current.lista.isSuccess).toBe(true));
  await act(() => result.current.salida.mutateAsync({ fecha: "2026-12-06", comentario: "" }));
  const consultas = mock.rpcCalls.filter(c => c.fn === "portal_almacenajes");
  expect(consultas.map(c => c.args)).toEqual([
    { p_servicio_id: "serv" }, { p_servicio_id: undefined }, { p_servicio_id: "serv" }, { p_servicio_id: undefined },
  ]);
});
