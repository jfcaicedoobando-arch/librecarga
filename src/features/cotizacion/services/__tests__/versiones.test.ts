import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ select: "", error: null as Error | null, data: [] as unknown[] }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({
      select: (cols: string) => {
        state.select = cols;
        return {
          eq: () => ({
            order: () => Promise.resolve({ data: state.data, error: state.error }),
          }),
        };
      },
    }),
  },
}));
vi.mock("@/services/bitacora/registrar", () => ({ registrarActividad: vi.fn() }));

import { fetchVersiones } from "../versiones";

describe("fetchVersiones", () => {
  beforeEach(() => {
    state.select = "";
    state.error = null;
    state.data = [{ id: "v1", cotizacion_id: "c1", organization_id: "o1", version_num: 1, folio: "COT-1", estado_al_snapshot: "Enviada", created_by: null, created_at: "2026-12-01" }];
  });

  it("consulta sólo metadatos sin snapshot ni costos_snapshot", async () => {
    const res = await fetchVersiones("c1");
    const cols = state.select.split(",").map((c) => c.trim());
    expect(res).toHaveLength(1);
    expect(cols).not.toContain("snapshot");
    expect(cols).not.toContain("costos_snapshot");
    expect(cols).toContain("estado_al_snapshot");
    expect(cols).toContain("version_num");
  });

  it("fetchVersiones propaga errores de la base de datos", async () => {
    state.error = new Error("DB fail");
    await expect(fetchVersiones("c1")).rejects.toThrow("DB fail");
  });
});
