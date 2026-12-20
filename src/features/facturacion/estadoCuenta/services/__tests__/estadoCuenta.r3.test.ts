import { describe, it, expect, vi, beforeEach } from "vitest";

const mock = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("@/services/__tests__/_supabaseChainMock");
  return createSupabaseMock();
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: mock.supabase }));

import { fetchEstadoCuenta } from "../estadoCuenta";

beforeEach(() => {
  mock.resetResults();
  mock.tableCalls.length = 0;
});

function rawFactura(id: string) {
  return {
    id,
    numero: `F-${id}`,
    cliente_id: "c1",
    cliente_nombre: "ACME",
    expediente: "EXP-1",
    moneda: "MXN",
    total: 100,
    tipo_cambio: 1,
    fecha_emision: "2026-01-01",
    fecha_vencimiento: "2026-02-01",
    estado: "Emitida",
    pagos_factura: [],
    factura_notas_credito: [],
  };
}

describe("fetchEstadoCuenta (FIN-H1)", () => {
  it("pagina más allá de 1000 filas con desempate por id y respeta filtros", async () => {
    const p1 = Array.from({ length: 1000 }, (_, i) => rawFactura(`f-${i}`));
    const p2 = [rawFactura("f-1000")];
    mock.setTableResultOnce("facturas", { data: p1, error: null });
    mock.setTableResultOnce("facturas", { data: p2, error: null });
    const rows = await fetchEstadoCuenta({
      clienteIds: ["c1"],
      desde: "2026-01-01",
      hasta: "2026-01-31",
      moneda: "MXN",
    });
    expect(rows).toHaveLength(1001);
    const calls = mock.tableCalls.filter((c) => c.table === "facturas");
    expect(calls).toHaveLength(2);
    expect(calls[0]?.ops).toContain("range");
    expect(calls[0]?.opArgs).toContainEqual(["id", { ascending: true }]);
    expect(calls[0]?.opArgs).toContainEqual(["fecha_emision", "2026-01-01"]);
    expect(calls[0]?.opArgs).toContainEqual(["fecha_emision", "2026-01-31"]);
    expect(calls[0]?.opArgs).toContainEqual(["moneda", "MXN"]);
  });

  it("fetchEstadoCuenta propaga errores de lectura", async () => {
    mock.setTableResultOnce("facturas", { data: null, error: new Error("ec fail") });
    await expect(fetchEstadoCuenta({ clienteIds: ["c1"] })).rejects.toThrow("ec fail");
  });
});
