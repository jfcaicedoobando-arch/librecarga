import { describe, it, expect, vi, beforeEach } from "vitest";
const mock = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("@/services/__tests__/_supabaseChainMock");
  return createSupabaseMock();
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: mock.supabase }));

import {
  importarMovimientos,
  listarMovimientos,
  sugerirCandidatos,
  conciliarConPago,
  type MovimientoBBVA,
} from "../conciliacion";


function makeMov(partial: Partial<MovimientoBBVA>): MovimientoBBVA {
  const base: MovimientoBBVA = {
    id: "m1",
    cuenta_bancaria_id: "c1",
    fecha: "2024-01-01",
    concepto: "C",
    referencia: "R",
    cargo: 0,
    abono: 0,
    saldo: 0,
    hash_dedupe: "h",
    // Ola v17: origen del movimiento (sistema vs. línea real del estado de cuenta).
    origen: "estado_cuenta",
    estado_conciliacion: "Pendiente",
    pago_proveedor_id: null,
    pago_factura_id: null,
    anticipo_proveedor_id: null,
    pago_proveedor_lote_id: null,
    pago_factura_lote_id: null,
    traspaso_id: null,
    conciliado_at: null,
    conciliado_por: null,
    motivo_ignorar: "",
    importado_en: "2024-01-01T00:00:00Z",
    importado_por: null,
    deleted_at: null,
    deleted_by: null,
    organization_id: "o1",
  };
  return { ...base, ...partial };
}


describe("conciliacion service", () => {
  beforeEach(() => {
    mock.resetResults();
    mock.tableCalls.length = 0;
    mock.rpcCalls.length = 0;
  });

  describe("importarMovimientos", () => {
    it("retorna ceros si no hay movimientos", async () => {
      const res = await importarMovimientos("c1", [], "u1");
      expect(res).toEqual({ total: 0, nuevos: 0, duplicados: 0 });
    });

    it("realiza upsert y cuenta nuevos", async () => {
      mock.setTableResult("bbva_movimientos", { data: [{ id: "1" }], error: null });
      const res = await importarMovimientos("c1", [{ 
        fecha: "2024-01-01", concepto: "C1", referencia: "R1", cargo: 0, abono: 100, saldo: 100, hash_dedupe: "h1" 
      }], "u1");
      expect(res.nuevos).toBe(1);
      expect(mock.tableCalls.some(c => c.table === "bbva_movimientos")).toBe(true);
    });

    it("lanza error si falla supabase", async () => {
      mock.setTableResult("bbva_movimientos", { data: null, error: new Error("db error") });
      await expect(importarMovimientos("c1", [{ 
        fecha: "2024-01-01", concepto: "C1", referencia: "R1", cargo: 0, abono: 100, saldo: 100, hash_dedupe: "h1" 
      }], "u1")).rejects.toThrow("db error");
    });
  });

  describe("listarMovimientos", () => {
    it("aplica filtros de cuenta y estado", async () => {
      mock.setTableResult("bbva_movimientos", { data: [], error: null });
      await listarMovimientos({ cuenta_bancaria_id: "c1", estado: "Pendiente" });
      const call = mock.tableCalls.find(c => c.table === "bbva_movimientos");
      expect(call?.ops).toContain("eq");
      expect(call?.ops).toContain("range");
    });

    it("FIN-H1: pagina resultados > 1000 filas con desempate por id", async () => {
      const p1 = Array.from({ length: 1000 }, (_, i) => makeMov({ id: `m-${i}` }));
      const p2 = [makeMov({ id: "m-1000" })];
      mock.setTableResultOnce("bbva_movimientos", { data: p1, error: null });
      mock.setTableResultOnce("bbva_movimientos", { data: p2, error: null });
      const res = await listarMovimientos({ cuenta_bancaria_id: "c1", desde: "2026-01-01", hasta: "2026-01-31" });
      expect(res).toHaveLength(1001);
      const calls = mock.tableCalls.filter(c => c.table === "bbva_movimientos");
      expect(calls).toHaveLength(2);
      expect(calls[0]?.opArgs).toContainEqual(["id", { ascending: true }]);
      expect(calls[0]?.opArgs).toContainEqual(["fecha", "2026-01-01"]);
      expect(calls[0]?.opArgs).toContainEqual(["fecha", "2026-01-31"]);
    });

    it("FIN-H1: propaga error de lectura en vez de devolver []", async () => {
      mock.setTableResultOnce("bbva_movimientos", { data: null, error: new Error("boom movs") });
      await expect(listarMovimientos({ cuenta_bancaria_id: "c1" })).rejects.toThrow("boom movs");
    });
  });

  describe("sugerirCandidatos", () => {
    it("retorna vacio si monto <= 0", async () => {
      const res = await sugerirCandidatos(makeMov({ cargo: 0, abono: 0 }));
      expect(res).toEqual([]);
    });

    it("busca en pagos_proveedor para cargos", async () => {
      mock.setTableResult("pagos_proveedor", { data: [], error: null });
      await sugerirCandidatos(makeMov({ cargo: 100, abono: 0, fecha: "2024-01-01" }), "MXN");
      expect(mock.tableCalls.some(c => c.table === "pagos_proveedor")).toBe(true);
    });
  });

  describe("conciliarConPago", () => {
    it.each(["cxc", "cxp"] as const)("envía una sola operación para %s", async (tipo) => {
      mock.setRpcResult("conciliar_movimiento_pago", { data: null, error: null });
      await conciliarConPago("mov", tipo, "pago");
      expect(mock.rpcCalls).toEqual([{ fn: "conciliar_movimiento_pago", args: { p_mov: "mov", p_tipo: tipo, p_pago: "pago" } }]);
      expect(mock.tableCalls).toEqual([]);
    });

    it("presenta el conflicto de concurrencia cuando el movimiento ya no está pendiente", async () => {
      mock.setRpcResult("conciliar_movimiento_pago", {
        data: null, error: { code: "P0001", message: "LC_CONCILIACION_CONCURRENTE" },
      });
      await expect(conciliarConPago("mov", "cxp", "pago")).rejects.toThrow("LC_CONFLICTO_CONCURRENCIA");
    });

    it("distingue el pago ya vinculado de otros errores de unicidad", async () => {
      mock.setRpcResult("conciliar_movimiento_pago", {
        data: null, error: { code: "23505", message: 'duplicate key violates "uq_bbva_movimientos_pago_proveedor"' },
      });
      await expect(conciliarConPago("mov", "cxp", "pago")).rejects.toMatchObject({
        code: "LC_MOVIMIENTO_YA_VINCULADO", name: "MovimientoVinculoError",
      });
    });
  });
});
