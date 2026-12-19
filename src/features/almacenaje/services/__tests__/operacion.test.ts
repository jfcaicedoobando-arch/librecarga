import { expect, it, vi } from "vitest";
import { fetchOperacionAlmacenaje } from "../operacion";

const mock = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("@/services/__tests__/_supabaseChainMock");
  return createSupabaseMock();
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: mock.supabase }));

it("conserva los cargos del embarque sin mostrar la tarifa de una cotización eliminada", async () => {
  const cargos = {
    moneda: "MXN", fecha_ingreso: "2026-12-01", fecha_salida: "2026-12-02",
    dias: 2, periodos: 2, periodicidad: "Diaria", unidad_cobro: "Tarima",
    cantidad_unidades: 1, cantidad_calculo: 2, tarifa_costo: 10, tarifa_venta: 15, minimo: 0, costo: 20, venta: 30,
  };
  mock.setTableResult("almacenaje_servicios", { data: { id: "s1", cotizacion_id: "c1" }, error: null });
  mock.setTableResult("almacenaje_salidas", { data: [], error: null });
  mock.setTableResult("cotizaciones", { data: null, error: null });
  mock.setRpcResult("almacenaje_calcular_cargos", { data: cargos, error: null });
  const resultado = await fetchOperacionAlmacenaje("e1");
  const servicioCall = mock.tableCalls.find(c => c.table === "almacenaje_servicios");
  expect(servicioCall?.opArgs[servicioCall.ops.indexOf("is")]).toEqual(["deleted_at", null]);
  const consulta = mock.tableCalls.find(c => c.table === "cotizaciones");
  expect(consulta?.opArgs[consulta.ops.indexOf("eq")]).toEqual(["id", "c1"]);
  expect(consulta?.opArgs[consulta.ops.indexOf("is")]).toEqual(["deleted_at", null]);
  expect(mock.tableCalls.some(c => c.table === "costeo_tarifas")).toBe(false);
  expect(resultado).toMatchObject({ tarifa: null, cargos });
});
