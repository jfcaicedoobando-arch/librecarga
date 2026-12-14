import { beforeEach, describe, expect, it, vi } from "vitest";

const mock = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("@/services/__tests__/_supabaseChainMock");
  return createSupabaseMock();
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: mock.supabase }));

beforeEach(() => {
  mock.tableCalls.length = 0;
  mock.rpcCalls.length = 0;
});

import { fetchCondicionesNaviera, fetchDemorasTramos, fetchTiposContenedorParaDemoras } from "../navieraCondiciones";
import { fetchCosteoRutas } from "../rutas";

describe("contratos de rutas y demoras", () => {
  it("respeta el alcance de las condiciones y admite relaciones vacías", async () => {
    mock.setTableResult("costeo_navieras_condiciones", {
      data: [{ id: "n", naviera: { name: "Prueba", code: "TEST" }, proveedor: null }], error: null,
    });
    expect(await fetchCondicionesNaviera("org")).toMatchObject([
      { id: "n", naviera_nombre: "Prueba", naviera_code: "TEST", proveedor_nombre: null },
    ]);
    expect(mock.tableCalls[0].opArgs).toContainEqual(["organization_id", "org"]);
    mock.setTableResult("costeo_naviera_demoras_tarifa", { data: [], error: null });
    mock.setTableResult("tipos_contenedor", { data: [], error: null });
    expect(await fetchDemorasTramos("n")).toEqual([]);
    expect(await fetchTiposContenedorParaDemoras()).toEqual([]);
  });

  it("distingue puertos con el mismo nombre y sin tarifas vigentes", async () => {
    mock.setTableResult("costeo_rutas", { data: [{
      puerto_origen: { name: "Puerto", code: "P1" }, puerto_destino: { name: "Puerto", code: "P2" },
      costeo_tarifas: [],
    }], error: null });
    expect(await fetchCosteoRutas("org")).toMatchObject([
      { puerto_origen_code: "P1", puerto_destino_code: "P2" },
    ]);
  });
});
