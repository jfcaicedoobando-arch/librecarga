import { describe, it, expect, beforeEach, vi } from "vitest";

const mock = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("@/services/__tests__/_supabaseChainMock");
  return createSupabaseMock();
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: mock.supabase }));

import { calcularDemorasEmbarque, eliminarDemorasAuto } from "../demorasEmbarque";

beforeEach(() => {
  mock.tableCalls.length = 0;
  mock.rpcCalls.length = 0;
});

describe("embarques/services/demorasEmbarque", () => {
  it("demorasEmb.calcular: invoca RPC calcular_demoras_embarque con id", async () => {
    mock.setRpcResult("calcular_demoras_embarque", { data: { dias_demora: 0, costo_usd: 0, venta_usd: 0 }, error: null });
    await calcularDemorasEmbarque("emb-1");
    expect(mock.rpcCalls[0].fn).toBe("calcular_demoras_embarque");
    expect(mock.rpcCalls[0].args).toEqual({ p_embarque_id: "emb-1" });
  });

  it("demorasEmb.calcular: normaliza el payload del RPC (B-097)", async () => {
    mock.setRpcResult("calcular_demoras_embarque", {
      data: {
        embarque_id: "emb-1",
        fecha_descarga_embarque: "2026-01-01",
        fecha_devolucion_embarque: "2026-01-10",
        dias_libres_default: 7,
        total_costo: 300,
        moneda_costo: "USD",
        total_venta_usd: 450,
        contenedores: [
          { contenedor_id: "c1", numero_contenedor: "ABC", tipo_contenedor: "40HC", dias_libres: 7, dias_en_puerto: 9, dias_excedidos: 2, monto_costo: 300, monto_venta_usd: 450 },
        ],
      },
      error: null,
    });
    const r = await calcularDemorasEmbarque("emb-1");
    expect(r.dias_excedidos).toBe(2);
    expect(r.dias_en_puerto).toBe(9);
    expect(r.sin_eventos).toBe(false);
    expect(r.total_costo_usd).toBe(300);
    expect(r.total_venta_usd).toBe(450);
    expect(r.contenedores[0].monto_costo_usd).toBe(300);
  });

  it("demorasEmb.calcular: marca sin_eventos cuando faltan fechas", async () => {
    mock.setRpcResult("calcular_demoras_embarque", {
      data: { embarque_id: "emb-1", fecha_descarga_embarque: null, fecha_devolucion_embarque: null, contenedores: [] },
      error: null,
    });
    const r = await calcularDemorasEmbarque("emb-1");
    expect(r.sin_eventos).toBe(true);
    expect(r.dias_excedidos).toBe(0);
  });

  it("demorasEmb.calcular: propaga error del RPC", async () => {
    mock.setRpcResult("calcular_demoras_embarque", { data: null, error: { message: "rpc fail" } });
    await expect(calcularDemorasEmbarque("e")).rejects.toThrow();
  });

  it("demorasEmb.eliminarAuto: invoca RPC eliminar_demoras_auto sin delete físico", async () => {
    mock.setRpcResult("eliminar_demoras_auto", { data: { eliminados_costo: 1, eliminados_venta: 2 }, error: null });
    await eliminarDemorasAuto("emb-1");
    expect(mock.rpcCalls).toContainEqual({ fn: "eliminar_demoras_auto", args: { p_embarque_id: "emb-1" } });
    expect(mock.tableCalls.some((c) => c.ops.includes("delete"))).toBe(false);
  });

  it("demorasEmb.eliminarAuto: propaga error de la RPC eliminar_demoras_auto", async () => {
    mock.setRpcResult("eliminar_demoras_auto", { data: null, error: { message: "LC_DEMORAS_BLOQUEADAS" } });
    await expect(eliminarDemorasAuto("e")).rejects.toThrow("LC_DEMORAS_BLOQUEADAS");
  });

  it("demorasEmb.calcular: con id vacío sigue llamando RPC", async () => {
    mock.setRpcResult("calcular_demoras_embarque", { data: { dias_demora: 0, costo_usd: 0, venta_usd: 0 }, error: null });
    await calcularDemorasEmbarque("");
    expect(mock.rpcCalls[0].args).toEqual({ p_embarque_id: "" });
  });
});

describe("audit147 · totales separados", () => {
  it("conserva importes nativos por moneda sin inventar TC", async () => {
    mock.setRpcResult("calcular_demoras_embarque", { data: {
      total_costo: null, moneda_costo: null,
      totales_costo_por_moneda: { USD: 1, MXN: 20, EUR: 0.33 },
    }, error: null });
    const r = await calcularDemorasEmbarque("emb-1");
    expect(r.totales_costo_por_moneda).toEqual({ USD: 1, MXN: 20, EUR: 0.33 });
  });
});


describe("audit147 · fechas efectivas del cálculo", () => {
  it("muestra el desglose si el RPC resolvió las fechas desde el contenedor", async () => {
    mock.setRpcResult("calcular_demoras_embarque", { data: {
      fecha_descarga_embarque: null, fecha_devolucion_embarque: null,
      totales_costo_por_moneda: { MXN: 20 },
      contenedores: [{ fecha_descarga: "2026-10-03", fecha_devolucion: "2026-10-05", dias_excedidos: 2 }],
    }, error: null });
    const r = await calcularDemorasEmbarque("emb");
    expect(r.sin_eventos).toBe(false);
    expect(r.dias_excedidos).toBe(2);
    expect(r.totales_costo_por_moneda).toEqual({ MXN: 20 });
  });
  it.each([{ contenedores: [] }, { contenedores: [{ fecha_descarga: "2026-10-03", fecha_devolucion: null }] }, { contenedores: [
    { fecha_descarga: "2026-10-03", fecha_devolucion: "2026-10-05" },
    { fecha_descarga: null, fecha_devolucion: "2026-10-05" },
  ] }])("mantiene aviso con fechas realmente incompletas: %j", async ({ contenedores }) => {
    mock.setRpcResult("calcular_demoras_embarque", { data: { contenedores }, error: null });
    const r = await calcularDemorasEmbarque("emb");
    expect(r.sin_eventos).toBe(true);
  });
});
