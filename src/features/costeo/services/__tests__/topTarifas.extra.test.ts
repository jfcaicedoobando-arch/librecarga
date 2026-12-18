import { makeTopRow } from "./tarifaVigente.fixture";
import { describe, it, expect, vi, beforeEach } from "vitest";
import type { TopTarifasParams } from "../topTarifas";
import type { CosteoTarifaRecargo } from "@/features/costeo/types";

const mock = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("@/services/__tests__/_supabaseChainMock");
  return createSupabaseMock();
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: mock.supabase }));

import { fetchTopTarifas, fetchRecargosDeTarifa } from "../topTarifas";

const RPC = "get_top_tarifas";
const RECARGOS = "costeo_tarifa_recargos";
const baseParams: TopTarifasParams = { puertoOrigenId: "po-1", puertoDestinoId: "pd-1", tipoContenedorId: "tc-1" };


beforeEach(() => { mock.resetResults(); });

describe("costeo/topTarifas (extra)", () => {
  it("01 — fetchTopTarifas: llama al RPC con los parámetros correctos", async () => {
    mock.setRpcResult(RPC, { data: [], error: null });
    await fetchTopTarifas(baseParams);
    expect(mock.rpcCalls[0].fn).toBe(RPC);
    const args = mock.rpcCalls[0].args as Record<string, string>;
    expect(args.p_puerto_origen_id).toBe("po-1");
  });

  it("02 — fetchTopTarifas: retorna arreglo vacío cuando data es null", async () => {
    mock.setRpcResult(RPC, { data: null, error: null });
    expect(await fetchTopTarifas(baseParams)).toEqual([]);
  });

  it("03 — fetchTopTarifas: retorna filas del RPC ordenadas por total_comparable", async () => {
    mock.setRpcResult(RPC, { data: [makeTopRow(), makeTopRow({ id:"t-2", flete_base:800 })], error: null });
    const res = await fetchTopTarifas(baseParams);
    expect(res).toHaveLength(2);
    expect(res[0].flete_base).toBe(800);
    expect(res[1].flete_base).toBe(1000);
  });

  it("04 — fetchTopTarifas: lanza error si RPC falla", async () => {
    mock.setRpcResult(RPC, { data: null, error: new Error("rpc fail") });
    await expect(fetchTopTarifas(baseParams)).rejects.toThrow("rpc fail");
  });

  it("05 — fetchTopTarifas: usa fecha provista en parámetros", async () => {
    mock.setRpcResult(RPC, { data: [], error: null });
    await fetchTopTarifas({ ...baseParams, fecha: "2026-03-15" });
    const args = mock.rpcCalls[0].args as Record<string, string>;
    expect(args.p_fecha).toBe("2026-03-15");
  });

  it("06 — fetchTopTarifas: pasa organizationId cuando se provee", async () => {
    mock.setRpcResult(RPC, { data: [], error: null });
    await fetchTopTarifas({ ...baseParams, organizationId: "org-42" });
    const args = mock.rpcCalls[0].args as Record<string, string>;
    expect(args.p_organization_id).toBe("org-42");
  });

  it("07 — fetchRecargosDeTarifa: llama tabla correcta con eq", async () => {
    mock.setTableResult(RECARGOS, { data: [], error: null });
    await fetchRecargosDeTarifa("tarifa-abc");
    expect(mock.tableCalls[0].table).toBe(RECARGOS);
    const eqIdx = mock.tableCalls[0].ops.indexOf("eq");
    expect(mock.tableCalls[0].opArgs[eqIdx]).toEqual(["tarifa_id", "tarifa-abc"]);
  });

  it("08 — fetchRecargosDeTarifa: retorna vacío cuando data es null", async () => {
    mock.setTableResult(RECARGOS, { data: null, error: null });
    expect(await fetchRecargosDeTarifa("x")).toEqual([]);
  });

  it("09 — fetchRecargosDeTarifa: retorna los recargos correctamente", async () => {
    const rows = [{ id:"r-1", tarifa_id:"t-1", concepto:"BAF", lado:"origen", monto:50, moneda:"USD" },
                  { id:"r-2", tarifa_id:"t-1", concepto:"CAF", lado:"destino", monto:80, moneda:"USD" }] as CosteoTarifaRecargo[];
    mock.setTableResult(RECARGOS, { data: rows, error: null });
    const res = await fetchRecargosDeTarifa("t-1");
    expect(res).toHaveLength(2);
    expect(res[1].concepto).toBe("CAF");
  });

  it("10 — fetchRecargosDeTarifa: lanza error si Supabase falla", async () => {
    mock.setTableResult(RECARGOS, { data: null, error: new Error("select fail") });
    await expect(fetchRecargosDeTarifa("t-1")).rejects.toThrow("select fail");
  });
});

/**
 * Etapa 2 — el RPC `get_top_tarifas` conserva todos los campos previos y
 * añade los cuatro de identidad de puertos (code/country origen y destino).
 */
describe("fetchTopTarifas · contrato TopTarifaRow (Etapa 2)", () => {
  it("devuelve los campos previos más code/country de ambos puertos", async () => {
    mock.setRpcResult(RPC, { data: [makeTopRow()], error: null });
    mock.setTableResult(RECARGOS, {
      data: [{ id: "r-1", tarifa_id: "t-1", concepto: "BAF", lado: "origen", monto: 200, moneda: "USD", incluido_en_total: true }] as CosteoTarifaRecargo[],
      error: null,
    });
    const [row] = await fetchTopTarifas(baseParams);
    // Campos previos representativos (no deben perderse).
    expect(row).toMatchObject({
      id: "t-1", organization_id: "org-1", agente_nombre: "Agente X", dias_credito: 30,
      naviera_nombre: "Nav Y", ruta_id: "ru-1", tipo_contenedor_nombre: "20'",
      total_comparable: 1200, dias_libres_demoras: 14, estado: "vigente",
    });
    // Nuevos de Etapa 2.
    expect(row.puerto_origen_code).toBe("CNSHA");
    expect(row.puerto_origen_country).toBe("China");
    expect(row.puerto_destino_code).toBe("MXZLO");
    expect(row.puerto_destino_country).toBe("México");
  });
});

it("lee juntas las candidatas y conserva los recargos en su propia tarifa", async () => {
  mock.setRpcResult(RPC, { data: [makeTopRow({ id: "t1" }), makeTopRow({ id: "t2" })], error: null });
  mock.setTableResult(RECARGOS, { data: [{ id: "r1", concepto: "BAF", tarifa_id: "t2",
    monto: 20, moneda: "USD", incluido_en_total: true, lado: "origen" }], error: null });
  const rows = await fetchTopTarifas(baseParams);
  expect(mock.tableCalls.filter(c => c.table === RECARGOS)).toHaveLength(1);
  expect(rows.find(r => r.id === "t1")?.recargos).toEqual([]);
  expect(rows.find(r => r.id === "t2")?.recargos?.[0]?.id).toBe("r1");
});
