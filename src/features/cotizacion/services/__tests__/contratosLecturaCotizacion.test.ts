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

import { fetchCotizaciones } from "../queries";
import { fetchCotizacionCostosForEmbarque } from "../costos";

describe("lectura de cotización por organización", () => {
  it("aplana los costos y vigencia sin cambiar los totales ni reciclar datos de otra fila", async () => {
    const primera = {
      id: "c1", subtotal: 120, moneda: "MXN", cotizacion_costos: [{ count: 2 }],
      costeo_tarifas: { vigente_hasta: "2026-12-24" },
    };
    mock.setTableResult("cotizaciones", { data: [primera, { id: "c2", subtotal: 0 }], error: null });
    const cotizaciones = await fetchCotizaciones("org");
    expect(cotizaciones).toMatchObject([
      { id: "c1", subtotal: 120, cotizacion_costos_count: 2, tarifa_vigente_hasta: "2026-12-24" },
      { id: "c2", subtotal: 0, cotizacion_costos_count: 0, tarifa_vigente_hasta: null },
    ]);
    expect(mock.tableCalls[0].opArgs).toContainEqual(["organization_id", "org"]);
  });

  it("lee sólo costos vigentes de la cotización elegida", async () => {
    const costo = { concepto: "Flete", moneda: "USD", costo_total: 127.5 };
    mock.setTableResult("cotizacion_costos", { data: [costo], error: null });
    expect(await fetchCotizacionCostosForEmbarque("c")).toEqual([costo]);
    expect(mock.tableCalls[0].opArgs).toContainEqual(["cotizacion_id", "c"]);
    expect(mock.tableCalls[0].opArgs).toContainEqual(["deleted_at", null]);
  });
});
