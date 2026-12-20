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

import { fetchComentariosOportunidad } from "../comentarios";
import { fetchHigieneOportunidades } from "../higiene";
import { getLead } from "../leads/queries";
import { fetchProximasActividades } from "../proximasActividades";
import { listTableros, listReportes } from "../reportes/reportesCrm";
import { fetchMetasActividad, fetchPresupuestoAnio } from "../metasPresupuesto";
import { getOportunidad } from "../oportunidades";
import { buscarAeropuertos } from "../pricing/aeropuertos";
import { leerCostoVsReal } from "../pricing/recotizarPricing";
import { listaRegistros } from "../pricing/versionesPricing";

describe("contratos de lectura comerciales", () => {
  it("consulta el presupuesto del año solicitado sin convertir la moneda", async () => {
    const fila = { id: "p", anio: 2026, mes: 10, monto: 430, moneda: "USD" };
    mock.setTableResult("crm_presupuesto_mensual", { data: [fila], error: null });
    expect(await fetchPresupuestoAnio(2026)).toEqual([fila]);
    expect(mock.tableCalls[0].opArgs).toContainEqual(["anio", 2026]);
  });

  it("respeta los filtros de actividades y reportes cuando no hay resultados activos", async () => {
    mock.setTableResult("crm_actividades", { data: [], error: null });
    mock.setTableResult("crm_tableros", { data: [{ id: "tab" }], error: null });
    mock.setTableResult("crm_reportes", { data: [], error: null });
    expect(await fetchProximasActividades("oportunidad", ["o"])).toEqual(new Map());
    expect(await listTableros("org-1")).toEqual([{ id: "tab" }]);
    expect(await listReportes("tab", "org-1")).toEqual([]);
    expect(mock.tableCalls[0].opArgs).toContainEqual(["fecha_completada", null]);
    expect(mock.tableCalls[2].opArgs).toContainEqual(["tablero_id", "tab"]);
    for (const llamada of mock.tableCalls) expect(llamada.opArgs).toContainEqual(["deleted_at", null]);
  });

  it("acepta sólo periodos conocidos en las metas y estados vigentes en higiene", async () => {
    const fila = { id: "1", periodo: "dia_60", reuniones: 3, cotizaciones: 1 };
    mock.setTableResult("crm_metas_actividad", { data: [fila], error: null });
    expect(await fetchMetasActividad()).toEqual([fila]);
    mock.setTableResult("crm_metas_actividad", { data: [{ ...fila, periodo: "inválido" }], error: null });
    await expect(fetchMetasActividad()).rejects.toThrow();
    const estado = { id: "2", estado_higiene: "por_vencer" };
    mock.setRpcResult("crm_higiene_oportunidades", { data: [estado], error: null });
    expect(await fetchHigieneOportunidades()).toEqual([estado]);
    mock.setRpcResult("crm_higiene_oportunidades", { data: [{ ...estado, estado_higiene: "" }], error: null });
    await expect(fetchHigieneOportunidades()).rejects.toThrow();
  });

  it("lee el nombre externo de la oportunidad sin cambiar al responsable o recuperar archivados", async () => {
    mock.setTableResult("crm_leads", { data: null, error: null });
    mock.setTableResult("crm_oportunidades", { data: { id: "o", vendedor_id: "v" }, error: null });
    mock.setTableResult("crm_comentarios_oportunidad", { data: [{ id: "c" }], error: null });
    mock.setRpcResult("crm_oportunidad_vendedor_externo", { data: "Broker", error: null });
    expect(await getLead("l")).toBeNull();
    expect(await getOportunidad("o")).toEqual({ id: "o", vendedor_id: "v", vendedor_externo: "Broker" });
    expect(await fetchComentariosOportunidad("o")).toEqual([{ id: "c" }]);
    for (const llamada of mock.tableCalls) expect(llamada.opArgs).toContainEqual(["deleted_at", null]);
  });

  it("descarta fragmentos de versiones, conserva cotizaciones de cero y filtra aeropuertos", async () => {
    const fila = { id: "s", costo: 0 };
    expect(listaRegistros([fila, null, "x", []])).toEqual([fila]);
    expect(listaRegistros("x")).toEqual([]);
    mock.setRpcResult("crm_pricing_costo_vs_real", { data: [fila], error: null });
    expect(await leerCostoVsReal(["s"])).toEqual([fila]);
    mock.setTableResult("aeropuertos", { data: [{ iata: "MEX" }], error: null });
    expect(await buscarAeropuertos("MEX")).toEqual([{ iata: "MEX" }]);
    expect(await buscarAeropuertos("%,()")).toEqual([]);
  });
});
