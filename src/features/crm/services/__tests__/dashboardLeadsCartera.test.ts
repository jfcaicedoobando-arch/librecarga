/**
 * Auditoría CRM v13.823.75 · hallazgo 5 — el KPI "Leads" del Resumen ejecutivo
 * contaba prospectos y convertidos (decía 3) mientras /crm/leads mostraba "2
 * leads en cartera". Semántica única: cartera activa (etapa Lead).
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

const mock = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("@/services/__tests__/_supabaseChainMock");
  return createSupabaseMock();
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: mock.supabase }));

import { fetchCrmDashboard } from "../dashboard";

beforeEach(() => {
  mock.tableCalls.length = 0;
  mock.resetResults();
  mock.setTableResult("crm_leads", { data: [], error: null, count: 0 } as never);
  mock.setTableResult("crm_oportunidades", { data: [], error: null });
  mock.setTableResult("crm_actividades", { data: [], error: null, count: 0 } as never);
  mock.setTableResult("crm_etapas_pipeline", { data: [], error: null });
});

describe("fetchCrmDashboard — KPI de leads en cartera", () => {
  it("cuenta sólo empresas Lead vivas, sin duplicar el lead de origen", async () => {
    mock.setTableResult("crm_leads", { data: [], error: null, count: 8 } as never);
    for (const count of [2, 1]) {
      mock.setTableResult("crm_empresas", { data: [], error: null, count } as never);
      const data = await fetchCrmDashboard("agente-1", "agente1@x.com");
      expect(data.kpis.leads).toBe(count);
    }
    const empresas = mock.tableCalls.filter((c) => c.table === "crm_empresas");
    expect(empresas).toHaveLength(2);
    for (const consulta of empresas) {
      expect(consulta.opArgs[consulta.ops.indexOf("eq")]).toEqual(["estado_crm", "Lead"]);
      expect(consulta.opArgs[consulta.ops.indexOf("is")]).toEqual(["deleted_at", null]);
    }
  });
});
