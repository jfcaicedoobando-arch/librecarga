import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
const mock = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("@/services/__tests__/_supabaseChainMock");
  return createSupabaseMock();
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: mock.supabase }));
import { useAutoConciliarExactos } from "../useAutoConciliarExactos";
import type { MovimientoBBVA } from "@/features/tesoreria/services";
const ajuste = { id: "ajuste", es_ajuste: true, monto: 1, moneda: "MXN", fecha_pago: "2026-10-07", referencia: null };
// SAFE-CAST: sólo se consumen cuenta, fecha, importes, id y estado en este flujo.
const mov = { id: "mov", cuenta_bancaria_id: "cuenta", cargo: 1, abono: 0, fecha: "2026-10-07", estado_conciliacion: "Pendiente" } as MovimientoBBVA;
beforeEach(() => {
  mock.resetResults(); mock.tableCalls.length = 0;
  mock.setTableResult("cuentas_bancarias", { data: { moneda: "MXN" }, error: null });
});
describe("auto-conciliación real con sugeridor filtrado", () => {
  it("excluye reintegros conciliados y REP agrupados aplicados o reservados antes de buscar candidatos", async () => {
    const abono = { ...mov, cargo: 0, abono: 63220 };
    const conciliar = vi.fn();
    const { result } = renderHook(() => useAutoConciliarExactos([
      { ...abono, repAgrupado: { folio: "P241" } },
      { ...abono, id: "reserva", repAgrupado: { folio: null } },
      { ...abono, id: "evergreen", abono: 63000, reintegroConciliado: true },
    ], conciliar));
    await act(() => result.current.handleConciliarExactos());
    expect(mock.tableCalls).toEqual([]);
    expect(conciliar).not.toHaveBeenCalled();
  });
  it("un ajuste exacto único no produce mutación", async () => {
    mock.setTableResult("pagos_proveedor", { data: [ajuste], error: null });
    const conciliar = vi.fn();
    const { result } = renderHook(() => useAutoConciliarExactos([mov], conciliar));
    await act(() => result.current.handleConciliarExactos());
    expect(conciliar).not.toHaveBeenCalled();
    expect(result.current.isAutoConciliando).toBe(false);
  });
  it("ajuste más pago monetario no vuelve ambiguo al pago válido", async () => {
    mock.setTableResult("pagos_proveedor", { data: [ajuste, { ...ajuste, id: "real", es_ajuste: false }], error: null });
    const conciliar = vi.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() => useAutoConciliarExactos([mov], conciliar));
    await act(() => result.current.handleConciliarExactos());
    expect(conciliar).toHaveBeenCalledExactlyOnceWith({ movId: "mov", tipo: "cxp", pagoId: "real" });
  });
});

it("no busca pagos automáticamente para un cargo directo", async () => {
  const aplicar = vi.fn();
  const { result } = renderHook(() => useAutoConciliarExactos([mov], aplicar, new Map([[mov.id, { directo: true }]])));
  await act(() => result.current.handleConciliarExactos());
  expect(aplicar).not.toHaveBeenCalled();
  expect(mock.tableCalls).toHaveLength(0);
});

it("consulta una vez por cuenta y por ejecución, también al fallar la lectura", async () => {
  const otra = { ...mov, id: "m2", cuenta_bancaria_id: "otra" };
  const aplicar = vi.fn();
  mock.setTableResult("cuentas_bancarias", { data: null, error: new Error("sin conexión") });
  const { result } = renderHook(() => useAutoConciliarExactos([mov, otra, { ...mov, id: "m3" }], aplicar));
  await act(() => result.current.handleConciliarExactos());
  expect(mock.tableCalls.filter(c => c.table === "cuentas_bancarias")).toHaveLength(2);
  expect(aplicar).not.toHaveBeenCalled();
  mock.setTableResult("cuentas_bancarias", { data: { moneda: "USD" }, error: null });
  mock.setTableResult("pagos_proveedor", { data: [], error: null });
  await act(() => result.current.handleConciliarExactos());
  expect(mock.tableCalls.filter(c => c.table === "cuentas_bancarias")).toHaveLength(4);
  expect(mock.tableCalls.filter(c => c.table === "pagos_proveedor")).toHaveLength(1);
});

it("envía 100 movimientos idénticos a revisión sin asignar el pago al primero", async () => {
  mock.setTableResult("pagos_proveedor", { data: [{ ...ajuste, es_ajuste: false }], error: null });
  const aplicar = vi.fn();
  const grupo = Array.from({ length: 100 }, (_, i) => ({ ...mov, id: String(i) }));
  const { result } = renderHook(() => useAutoConciliarExactos(grupo, aplicar));
  await act(() => result.current.handleConciliarExactos());
  expect(mock.tableCalls.map(c => c.table)).toEqual(["cuentas_bancarias"]);
  expect(aplicar).not.toHaveBeenCalled();
});

it.each([{ forma_pago: "01" }, { forma_pago: " Efectivo " }, { cuenta_bancaria_id: "otra" },
  { lote_id: "lote" }, { estado_rep: "Cancelado" }])("no autoconcilia cobros incompatibles %j", async datos => {
  mock.setTableResult("pagos_factura", { data: [{ ...ajuste, ...datos }], error: null });
  const aplicar = vi.fn();
  const { result } = renderHook(() => useAutoConciliarExactos([{ ...mov, cargo: 0, abono: 1 }], aplicar));
  await act(() => result.current.handleConciliarExactos());
  expect(aplicar).not.toHaveBeenCalled();
});

it.each(["USD", "EUR"])("incluye los centavos en ambos límites para %s", async moneda => {
  mock.setTableResult("cuentas_bancarias", { data: { moneda }, error: null });
  const aplicar = vi.fn();
  const { result } = renderHook(() => useAutoConciliarExactos([{ ...mov, cargo: 0, abono: 32.02 }], aplicar));
  await act(() => result.current.handleConciliarExactos());
  const cobros = mock.tableCalls.find(c => c.table === "pagos_factura");
  expect(cobros?.opArgs).toContainEqual(["monto", 31.97]);
  expect(cobros?.opArgs).toContainEqual(["monto", 32.07]);
});
