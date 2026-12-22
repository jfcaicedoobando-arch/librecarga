/**
 * N10 (v13.823.390) — `public.cartera_pendiente()` termina en LIMIT 500. La
 * pantalla no debe presentar ese corte como la cartera completa: se acompaña
 * del conteo real y se marca `truncado`.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
const mock = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("@/services/__tests__/_supabaseChainMock");
  return createSupabaseMock();
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: mock.supabase }));

import { derivarLoteCobro, puedeSeleccionarCobro } from "../../routes/_sections/carteraLote";
import { fetchCarteraPendiente, CARTERA_PENDIENTE_LIMITE } from "../bandejas";

const fila = (i: number) => ({ factura_id: `f-${i}`, moneda: "MXN", total: 100, saldo: 100, pagado: 0 });

describe("fetchCarteraPendiente — señal de truncamiento", () => {
  beforeEach(() => {
    mock.resetResults();
  });

  it("marca truncado cuando la base tiene más facturas que el tope", async () => {
    mock.setRpcResult("cartera_pendiente", {
      data: Array.from({ length: CARTERA_PENDIENTE_LIMITE }, (_, i) => fila(i)),
      error: null,
    });
    mock.setRpcResult("cartera_pendiente_total", { data: 812, error: null });
    const r = await fetchCarteraPendiente();
    expect(r.rows).toHaveLength(CARTERA_PENDIENTE_LIMITE);
    expect(r.total).toBe(812);
    expect(r.truncado).toBe(true);
  });

  it("no marca truncado cuando cabe completa", async () => {
    mock.setRpcResult("cartera_pendiente", { data: [fila(1), fila(2)], error: null });
    mock.setRpcResult("cartera_pendiente_total", { data: 2, error: null });
    const r = await fetchCarteraPendiente();
    expect(r.truncado).toBe(false);
    expect(r.total).toBe(2);
  });

  it("propaga el error del conteo (nunca un total inventado)", async () => {
    mock.setRpcResult("cartera_pendiente", { data: [fila(1)], error: null });
    mock.setRpcResult("cartera_pendiente_total", {
      data: null,
      error: { message: "permission denied" },
    });
    await expect(fetchCarteraPendiente()).rejects.toMatchObject({
      message: "permission denied",
    });
  });
  it("AUD116: conserva método fiscal de cada factura hasta las candidatas de lote", async () => {
    const rows = [1, 2].map((i) => ({ ...fila(i), cliente_id: "c1", cliente_nombre: "Cliente", fecha_emision: "2026-10-01" }));
    mock.setRpcResult("cartera_pendiente", { data: rows, error: null });
    mock.setRpcResult("cartera_pendiente_total", { data: 2, error: null });
    mock.setTableResult("facturas", { data: [{ id: "f-1", metodo_pago: "PUE", uuid_fiscal: "uuid1" }, { id: "f-2", metodo_pago: "PPD", uuid_fiscal: "uuid2" }], error: null });
    const r = await fetchCarteraPendiente();
    const lote = derivarLoteCobro(r.rows);
    expect(lote?.facturas.map((f) => f.metodo_pago)).toEqual(["PUE", "PPD"]);
    expect(lote?.facturas.map((f) => f.es_ppd_timbrada)).toEqual([false, true]);
    expect(lote?.facturas[0].fecha_emision).toBe("2026-10-01");
  });

  it("AUD116: no muestra preflight como confiable si falla la lectura fiscal", async () => {
    mock.setRpcResult("cartera_pendiente", { data: [fila(1)], error: null });
    mock.setRpcResult("cartera_pendiente_total", { data: 1, error: null });
    mock.setTableResult("facturas", { data: null, error: { message: "fiscal offline" } });
    await expect(fetchCarteraPendiente()).rejects.toMatchObject({ message: "fiscal offline" });
  });

  it("bloquea el cobro de originales en sustitución y revisa todos los enlaces por lote", async () => {
    mock.setRpcResult("cartera_pendiente", { data: [1, 2, 3, 4].map(fila), error: null });
    mock.setRpcResult("cartera_pendiente_total", { data: 4, error: null });
    mock.setTableResultOnce("facturas", {
      data: [1, 2, 3, 4].map(i => ({ id: "f-" + i, metodo_pago: "PPD", sustituida_por: "s-" + i })),
      error: null,
    });
    mock.setTableResultOnce("facturas", {
      data: [{ id: "s-1", estado: "Borrador" }, { id: "s-2", estado: "Emitida" }, { id: "s-3", estado: "Cancelada" }],
      error: null,
    });
    const { rows } = await fetchCarteraPendiente();
    expect(rows.map(puedeSeleccionarCobro)).toEqual([false, false, true, false]);
    expect(mock.tableCalls).toHaveLength(2);
    expect(mock.tableCalls[1].opArgs).toContainEqual(["id", ["s-1", "s-2", "s-3", "s-4"]]);
  });

  it("excluye facturas PUE que ya tienen un pago activo registrado y conserva PUE sin pago y PPD parcial", async () => {
    mock.setRpcResult("cartera_pendiente", {
      data: [
        { ...fila(1), pagado: 100, saldo: 0.01 },
        { ...fila(2), pagado: 0, saldo: 100 },
        { ...fila(3), pagado: 50, saldo: 50 },
      ],
      error: null,
    });
    mock.setRpcResult("cartera_pendiente_total", { data: 3, error: null });
    mock.setTableResult("facturas", {
      data: [
        { id: "f-1", metodo_pago: "PUE", uuid_fiscal: "u1" },
        { id: "f-2", metodo_pago: "PUE", uuid_fiscal: "u2" },
        { id: "f-3", metodo_pago: "PPD", uuid_fiscal: "u3" },
      ],
      error: null,
    });
    const r = await fetchCarteraPendiente();
    expect(r.rows.map((row) => row.factura_id)).toEqual(["f-2", "f-3"]);
    expect(r.total).toBe(2);
  });

});
