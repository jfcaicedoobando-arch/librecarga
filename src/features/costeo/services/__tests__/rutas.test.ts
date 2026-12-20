import { describe, it, expect, vi, beforeEach } from "vitest";

const mock = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("@/services/__tests__/_supabaseChainMock");
  return createSupabaseMock();
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: mock.supabase }));

import {
  CosteoRutaDuplicadaError,
  CosteoRutaMismoPuertoError,
  fetchCosteoRutas,
  insertCosteoRuta,
  deleteCosteoRuta,
  MENSAJE_RUTA_CON_TARIFAS,
} from "../rutas";


const ORG = "00000000-0000-0000-0000-000000000001";

beforeEach(() => {
  mock.tableCalls.length = 0;
});

describe("costeo/services/rutas", () => {
  it("fetchCosteoRutas aplana puerto_origen/destino a nombres", async () => {
    mock.setTableResult("costeo_rutas", {
      data: [
        {
          id: "r1",
          puerto_origen_id: "po",
          puerto_destino_id: "pd",
          puerto_origen: { name: "Shanghai" },
          puerto_destino: { name: "Manzanillo" },
          costeo_tarifas: [],
        },
      ],
      error: null,
    });
    const res = await fetchCosteoRutas(ORG);
    expect(res[0].puerto_origen_nombre).toBe("Shanghai");
    expect(res[0].puerto_destino_nombre).toBe("Manzanillo");
    expect(res[0].tarifas_vigentes_count).toBe(0);
    expect(res[0].proveedores_count).toBe(0);
  });

  it("fetchCosteoRutas agrega conteos de tarifas vigentes y proveedores", async () => {
    const futura = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
    const pasada = new Date(Date.now() - 5 * 86400000).toISOString().slice(0, 10);
    mock.setTableResult("costeo_rutas", {
      data: [
        {
          id: "r1",
          puerto_origen_id: "po",
          puerto_destino_id: "pd",
          activa: true,
          puerto_origen: { name: "Ningbo" },
          puerto_destino: { name: "Lázaro Cárdenas" },
          costeo_tarifas: [
            { estado: "vigente", vigente_hasta: futura, updated_at: "2026-06-10T00:00:00Z", agente_id: "a1" },
            { estado: "vigente", vigente_hasta: futura, updated_at: "2026-06-15T00:00:00Z", agente_id: "a2" },
            { estado: "vencida", vigente_hasta: pasada, updated_at: "2026-01-01T00:00:00Z", agente_id: "a3" },
            { estado: "vigente", vigente_hasta: pasada, updated_at: "2026-01-01T00:00:00Z", agente_id: "a4" },
          ],
        },
      ],
      error: null,
    });
    const [ruta] = await fetchCosteoRutas(ORG);
    expect(ruta.tarifas_vigentes_count).toBe(2);
    expect(ruta.proveedores_count).toBe(2);
    expect(ruta.proxima_expiracion).toBe(futura);
    expect(ruta.ultima_actualizacion_tarifa).toBe("2026-06-15T00:00:00Z");
  });



  it("insertCosteoRuta incluye organization_id en el payload", async () => {
    mock.setTableResult("costeo_rutas", { data: { id: "r2" }, error: null });
    await insertCosteoRuta(ORG, { puerto_origen_id: "po", puerto_destino_id: "pd" });
    const payload = mock.getMutationPayload("costeo_rutas", "insert") as Record<string, unknown>;
    expect(payload.organization_id).toBe(ORG);
    expect(payload.puerto_origen_id).toBe("po");
  });

  it("insertCosteoRuta acepta rutas globales (Rotterdam → Veracruz)", async () => {
    mock.setTableResult("costeo_rutas", { data: { id: "r3" }, error: null });
    await insertCosteoRuta(ORG, { puerto_origen_id: "nlrtm", puerto_destino_id: "mxver" });
    const payload = mock.getMutationPayload("costeo_rutas", "insert") as Record<string, unknown>;
    expect(payload.puerto_origen_id).toBe("nlrtm");
    expect(payload.puerto_destino_id).toBe("mxver");
    expect(payload.organization_id).toBe(ORG);
  });

  it("insertCosteoRuta rechaza origen igual a destino", async () => {
    await expect(insertCosteoRuta(ORG, { puerto_origen_id: "mxzlo", puerto_destino_id: "mxzlo" }))
      .rejects.toBeInstanceOf(CosteoRutaMismoPuertoError);
  });


  it("insertCosteoRuta traduce duplicados a error de negocio", async () => {
    mock.setTableResult("costeo_rutas", {
      data: null,
      error: { code: "23505", message: "duplicate key value violates unique constraint" },
    });
    await expect(insertCosteoRuta(ORG, { puerto_origen_id: "po", puerto_destino_id: "pd" }))
      .rejects.toBeInstanceOf(CosteoRutaDuplicadaError);
  });

  it("insertCosteoRuta traduce duplicado aunque el constraint name difiera", async () => {
    mock.setTableResult("costeo_rutas", {
      data: null,
      error: { code: "23505", message: "duplicate key value violates unique constraint \"costeo_rutas_pkey_v2\"" },
    });
    await expect(insertCosteoRuta(ORG, { puerto_origen_id: "po", puerto_destino_id: "pd" }))
      .rejects.toBeInstanceOf(CosteoRutaDuplicadaError);
  });

  it("deleteCosteoRuta usa delete().eq('id', ...)", async () => {
    mock.setTableResult("costeo_rutas", { data: null, error: null });
    await deleteCosteoRuta("r1");
    const call = mock.tableCalls.find((c) => c.table === "costeo_rutas");
    expect(call?.ops).toContain("delete");
  });

  it("Sentry 8E: ruta con tarifas → mensaje en español y error esperado", async () => {
    mock.setTableResult("costeo_rutas", { data: null, error: {
      code: "23503",
      message: 'update or delete on table "costeo_rutas" violates foreign key constraint "costeo_tarifas_ruta_id_fkey" on table "costeo_tarifas"',
      details: 'Key is still referenced from table "costeo_tarifas".',
    } });
    const err = await deleteCosteoRuta("r1").catch((e: unknown) => e) as { message: string; expected: boolean };
    expect(err.message).toBe(MENSAJE_RUTA_CON_TARIFAS);
    expect(err.expected).toBe(true);
  });
});

/**
 * Etapa 2 — el servicio de rutas mapea UN/LOCODE y país de ambos puertos.
 * Pasos: 1) pide name/code/country al catálogo; 2) mapea los seis campos;
 * 3) filas legacy sin code/country quedan en null (no undefined).
 */
describe("costeo/services/rutas · identidad de puertos (Etapa 2)", () => {
  it("mapea code y country de origen y destino", async () => {
    mock.setTableResult("costeo_rutas", {
      data: [
        {
          id: "r-nl",
          puerto_origen_id: "po",
          puerto_destino_id: "pd",
          puerto_origen: { name: "Rotterdam", code: "NLRTM", country: "Países Bajos" },
          puerto_destino: { name: "Veracruz", code: "MXVER", country: "México" },
          costeo_tarifas: [],
        },
      ],
      error: null,
    });
    const [ruta] = await fetchCosteoRutas(ORG);
    expect(ruta.puerto_origen_nombre).toBe("Rotterdam");
    expect(ruta.puerto_origen_code).toBe("NLRTM");
    expect(ruta.puerto_origen_country).toBe("Países Bajos");
    expect(ruta.puerto_destino_code).toBe("MXVER");
    expect(ruta.puerto_destino_country).toBe("México");
  });

  it("filas legacy sin code/country devuelven null", async () => {
    mock.setTableResult("costeo_rutas", {
      data: [
        {
          id: "r-legacy",
          puerto_origen_id: "po",
          puerto_destino_id: "pd",
          puerto_origen: { name: "Shanghai" },
          puerto_destino: { name: "Manzanillo" },
          costeo_tarifas: [],
        },
      ],
      error: null,
    });
    const [ruta] = await fetchCosteoRutas(ORG);
    expect(ruta.puerto_origen_code).toBeNull();
    expect(ruta.puerto_destino_country).toBeNull();
  });

  it("OPS-M12: pagina fetchCosteoRutas con order('id') y range", async () => {
    const page1 = Array.from({ length: 1000 }, (_, i) => ({
      id: `r-${i}`, puerto_origen_id: "po", puerto_destino_id: "pd",
      puerto_origen: { name: "A" }, puerto_destino: { name: "B" }, costeo_tarifas: [],
    }));
    const page2 = [{
      id: "r-1000", puerto_origen_id: "po", puerto_destino_id: "pd",
      puerto_origen: { name: "C" }, puerto_destino: { name: "D" }, costeo_tarifas: [],
    }];
    mock.setTableResult("costeo_rutas", { data: page1, error: null });
    let callIdx = 0;
    const origFrom = mock.supabase.from;
    mock.supabase.from = vi.fn((table: string) => {
      if (table === "costeo_rutas") {
        callIdx += 1;
        mock.setTableResult("costeo_rutas", { data: callIdx === 1 ? page1 : page2, error: null });
      }
      return origFrom(table);
    });
    const rows = await fetchCosteoRutas(ORG);
    mock.supabase.from = origFrom;
    expect(rows).toHaveLength(1001);
    expect(rows[1000].puerto_origen_nombre).toBe("C");
    const call = mock.tableCalls[0];
    expect(call.opArgs).toContainEqual(["id"]);
    expect(call.opArgs).toContainEqual([0, 999]);
    expect(mock.tableCalls[1].opArgs).toContainEqual([1000, 1999]);
  });

  it("OPS-M12: propaga error de puertos en nombreRuta al insertar", async () => {
    mock.setTableResult("costeo_rutas", { data: { id: "r-err" }, error: null });
    mock.setTableResult("puertos", { data: null, error: new Error("puertos fail") });
    await expect(insertCosteoRuta(ORG, { puerto_origen_id: "po", puerto_destino_id: "pd" }))
      .rejects.toThrow("puertos fail");
  });
});
