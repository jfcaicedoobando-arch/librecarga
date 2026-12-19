import { beforeEach, describe, expect, it, vi } from "vitest";

const chainMock = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("@/services/__tests__/_supabaseChainMock");
  return createSupabaseMock();
});

vi.mock("@/integrations/supabase/client", () => ({ supabase: chainMock.supabase }));

import { calcularFlujo } from "@/features/tesoreria/domain/resumenHelpers";
import { listarTraspasos } from "@/features/tesoreria/services/traspasos";

beforeEach(() => {
  chainMock.resetResults();
  chainMock.tableCalls.length = 0;
});

describe("auditR2 tesorería · flujo y traspasos", () => {
  it("calcularFlujo no mete monedas desconocidas en el bucket MXN", () => {
    const flujo = calcularFlujo(
      [
        { id: "c1", numero: "F-1", cliente_nombre: "ACME", fecha_vencimiento: "2026-10-10", saldo: 500, moneda: "CAD" },
        { id: "c2", numero: "F-2", cliente_nombre: "ACME", fecha_vencimiento: "2026-10-10", saldo: 100, moneda: "MXN" },
      ],
      [
        { id: "p1", folio_proveedor: "FP-1", proveedor_nombre: "Prov", fecha_vencimiento: "2026-10-10", fecha_programada_pago: null, saldo: 300, moneda: "GBP" },
      ],
      () => true,
      { usdMxn: 20, eurMxn: 22 },
    );
    expect(flujo.por_cobrar_mxn).toBe(100);
    expect(flujo.por_pagar_mxn).toBe(0);
    expect(flujo.flujo_incompleto).toBe(true);
  });

  it("listarTraspasos usa unwrapOr y devuelve [] cuando data es null", async () => {
    chainMock.setTableResult("traspasos_bancarios", { data: null, error: null });
    expect(await listarTraspasos()).toEqual([]);
  });
});
