import { describe, it, expect, beforeEach, vi } from "vitest";

const mock = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("@/services/__tests__/_supabaseChainMock");
  return createSupabaseMock();
});

vi.mock("@/integrations/supabase/client", () => ({
  supabase: mock.supabase,
}));

import {
  esPagoProveedorConciliable,
  esAjusteProveedorPersistido,
  esPagoProveedorConciliablePersistido,
  assertPagoProveedorMonetario,
} from "@/features/tesoreria/services/conciliacionPagoProveedorGuard";
import { MovimientoVinculoError } from "@/features/tesoreria/services/conciliacionErrors";

describe("conciliacionPagoProveedorGuard", () => {
  beforeEach(() => {
    mock.resetResults();
  });

  it("esPagoProveedorConciliable acepta transferencia sin lote y rechaza ajustes, lotes o efectivo/01", () => {
    expect(esPagoProveedorConciliable({ es_ajuste: false, lote_id: null, metodo_pago: "transferencia" })).toBe(true);
    expect(esPagoProveedorConciliable({ es_ajuste: true, lote_id: null, metodo_pago: "transferencia" })).toBe(false);
    expect(esPagoProveedorConciliable({ es_ajuste: false, lote_id: "lote-1", metodo_pago: "transferencia" })).toBe(false);
    expect(esPagoProveedorConciliable({ es_ajuste: false, lote_id: null, metodo_pago: " Efectivo " })).toBe(false);
    expect(esPagoProveedorConciliable({ es_ajuste: false, lote_id: null, metodo_pago: "01" })).toBe(false);
  });

  it("esAjusteProveedorPersistido y esPagoProveedorConciliablePersistido consultan la clasificación en BD", async () => {
    mock.setTableResultOnce("pagos_proveedor", {
      data: { es_ajuste: true, lote_id: null, metodo_pago: "transferencia" },
      error: null,
    });
    expect(await esAjusteProveedorPersistido("pago-1")).toBe(true);

    mock.setTableResultOnce("pagos_proveedor", {
      data: { es_ajuste: false, lote_id: null, metodo_pago: "03" },
      error: null,
    });
    expect(await esPagoProveedorConciliablePersistido("pago-2")).toBe(true);
  });

  it("assertPagoProveedorMonetario lanza LC_MOVIMIENTO_PAGO_NO_VERIFICABLE ante error o es_ajuste no booleano", async () => {
    mock.setTableResultOnce("pagos_proveedor", { data: null, error: new Error("RLS") });
    await expect(assertPagoProveedorMonetario("pago-err")).rejects.toMatchObject({
      code: "LC_MOVIMIENTO_PAGO_NO_VERIFICABLE",
    });

    mock.setTableResultOnce("pagos_proveedor", { data: { es_ajuste: null }, error: null });
    await expect(assertPagoProveedorMonetario("pago-null")).rejects.toBeInstanceOf(MovimientoVinculoError);
  });

  it("assertPagoProveedorMonetario rechaza ajustes no monetarios y pagos en efectivo o de lote", async () => {
    mock.setTableResultOnce("pagos_proveedor", {
      data: { es_ajuste: true, lote_id: null, metodo_pago: "03" },
      error: null,
    });
    await expect(assertPagoProveedorMonetario("pago-aj")).rejects.toMatchObject({
      code: "LC_MOVIMIENTO_AJUSTE_NO_MONETARIO",
    });

    mock.setTableResultOnce("pagos_proveedor", {
      data: { es_ajuste: false, lote_id: "lote-9", metodo_pago: "03" },
      error: null,
    });
    await expect(assertPagoProveedorMonetario("pago-lote")).rejects.toMatchObject({
      code: "LC_MOVIMIENTO_PAGO_NO_CONCILIABLE",
    });

    mock.setTableResultOnce("pagos_proveedor", {
      data: { es_ajuste: false, lote_id: null, metodo_pago: "03" },
      error: null,
    });
    await expect(assertPagoProveedorMonetario("pago-ok")).resolves.toBeUndefined();
  });
});
