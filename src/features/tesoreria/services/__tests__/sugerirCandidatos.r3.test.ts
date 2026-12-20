import { describe, it, expect, vi, beforeEach } from "vitest";

const mock = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("@/services/__tests__/_supabaseChainMock");
  return createSupabaseMock();
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: mock.supabase }));

import { candidatosCxp, candidatosCxc, type Ventana } from "../sugerirCandidatos.consultas";

const ventana: Ventana = {
  desdeIso: "2026-01-01",
  hastaIso: "2026-01-10",
  min: 99,
  max: 101,
  moneda: "MXN",
  monto: 100,
  fechaMov: "2026-01-05",
  cuenta: "cta-1",
};

beforeEach(() => {
  mock.resetResults();
  mock.tableCalls.length = 0;
});

describe("sugerirCandidatos.consultas (FIN-H7)", () => {
  it("candidatosCxp usa !inner, excluye Cancelada/deleted_at y filtra por cuenta_bancaria_id", async () => {
    mock.setTableResult("pagos_proveedor", {
      data: [
        {
          id: "pp-otra",
          fecha_pago: "2026-01-05",
          monto: 100,
          moneda: "MXN",
          referencia: "R1",
          es_ajuste: false,
          cuenta_bancaria_id: "cta-2",
          proveedor_facturas: { proveedor_nombre: "Prov 2" },
        },
        {
          id: "pp-ok",
          fecha_pago: "2026-01-05",
          monto: 100,
          moneda: "MXN",
          referencia: "R2",
          es_ajuste: false,
          cuenta_bancaria_id: "cta-1",
          proveedor_facturas: { proveedor_nombre: "Prov 1" },
        },
      ],
      error: null,
    });
    mock.setTableResult("bbva_movimientos", { data: [], error: null });

    const res = await candidatosCxp(ventana);
    expect(res.candidatos.map((c) => c.pago_id)).toEqual(["pp-ok"]);
    const call = mock.tableCalls.find((c) => c.table === "pagos_proveedor");
    expect(String(call?.opArgs.find((a) => typeof a[0] === "string" && a[0].includes("!inner"))?.[0] ?? "")).toContain("proveedor_facturas!inner");
    expect(call?.opArgs).toContainEqual(["proveedor_facturas.deleted_at", null]);
    expect(call?.opArgs).toContainEqual(["proveedor_facturas.estado", "Cancelada"]);
  });

  it("candidatosCxc usa !inner y excluye facturas Cancelada/deleted_at", async () => {
    mock.setTableResult("pagos_factura", { data: [], error: null });
    await candidatosCxc(ventana);
    const call = mock.tableCalls.find((c) => c.table === "pagos_factura");
    expect(String(call?.opArgs.find((a) => typeof a[0] === "string" && a[0].includes("!inner"))?.[0] ?? "")).toContain("facturas!inner");
    expect(call?.opArgs).toContainEqual(["facturas.deleted_at", null]);
    expect(call?.opArgs).toContainEqual(["facturas.estado", "Cancelada"]);
  });
});
