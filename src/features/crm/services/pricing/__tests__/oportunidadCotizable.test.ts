import { beforeEach, expect, it, vi } from "vitest";
import { oportunidadCotizable } from "../oportunidadCotizable";
import { listarBandejaPricing, listarSolicitudesOportunidad, obtenerSolicitud } from "../pricingCrm";

const db = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("@/services/__tests__/_supabaseChainMock");
  return createSupabaseMock();
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: db.supabase }));
const etapa = { organization_id: "org", tipo: "abierta", activa: true, deleted_at: null } as const;
const oportunidad = { id: "op", organization_id: "org", deleted_at: null, etapa };
const solicitud = { oportunidad_id: "op", organization_id: "org", oportunidad };

beforeEach(() => db.resetResults());

it("lee la etapa en cada consulta de Pricing sin descartar solicitudes históricas ni consultar por fila", async () => {
  const filas = [solicitud, { ...solicitud, oportunidad: null }];
  db.setTableResult("crm_solicitudes_pricing", { data: filas, count: 2, error: null });
  expect((await listarBandejaPricing("todos", 0)).filas).toEqual(filas);
  expect(await listarSolicitudesOportunidad("op")).toEqual(filas);
  db.setTableResult("crm_solicitudes_pricing", { data: solicitud, error: null });
  expect(await obtenerSolicitud("sol")).toEqual(solicitud);
  expect(db.tableCalls).toHaveLength(3);
  for (const call of db.tableCalls) {
    const columnas = call.opArgs[call.ops.indexOf("select")][0];
    expect(columnas).toContain("oportunidad:crm_oportunidades");
    expect(columnas).toContain("etapa:crm_etapas_pipeline");
    expect(columnas).not.toContain("!inner");
  }
});

it("permite una etapa abierta y las solicitudes sin oportunidad", () => {
  expect(oportunidadCotizable(solicitud)).toBe(true);
  expect(oportunidadCotizable({ ...solicitud, oportunidad_id: null, oportunidad: null })).toBe(true);
});

it.each([
  null, { ...oportunidad, id: "otra" }, { ...oportunidad, organization_id: "otra" },
  { ...oportunidad, deleted_at: "2026-12-01" }, { ...oportunidad, etapa: null },
  { ...oportunidad, etapa: { ...etapa, organization_id: "otra" } },
  { ...oportunidad, etapa: { ...etapa, activa: false } },
  { ...oportunidad, etapa: { ...etapa, deleted_at: "2026-12-01" } },
] as const)("bloquea oportunidades no disponibles para la solicitud (%o)", (op) => {
  expect(oportunidadCotizable({ ...solicitud, oportunidad: op })).toBe(false);
});
