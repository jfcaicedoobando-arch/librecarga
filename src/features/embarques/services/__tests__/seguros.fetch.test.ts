import { beforeEach, describe, expect, it, vi } from "vitest";

const result = vi.hoisted(() => ({ data: [] as unknown, error: null as unknown }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({
      select: () => ({
        eq: () => ({
          is: () => ({
            order: () => Promise.resolve(result),
          }),
        }),
      }),
    }),
  },
}));
vi.mock("../bitacoraEmbarques", () => ({ registrarBitacoraEmbarque: vi.fn() }));

import { fetchSegurosEmbarque } from "../seguros";

describe("fetchSegurosEmbarque", () => {
  beforeEach(() => {
    result.data = [];
    result.error = null;
  });

  it("propaga errores de lectura en vez de devolver [] silenciosamente", async () => {
    result.data = null;
    result.error = { message: "permission denied", code: "42501" };
    await expect(fetchSegurosEmbarque("emb-1")).rejects.toThrow(/permission denied/);
  });

  it("retorna las pólizas vivas cuando la consulta tiene éxito", async () => {
    result.data = [{ id: "seg-1", embarque_id: "emb-1", moneda: "MXN" }];
    await expect(fetchSegurosEmbarque("emb-1")).resolves.toEqual([{ id: "seg-1", embarque_id: "emb-1", moneda: "MXN" }]);
  });

  it("rechaza una moneda no soportada en vez de re-etiquetarla", async () => {
    result.data = [{ id: "seg-2", embarque_id: "emb-1", moneda: "GBP" }];
    await expect(fetchSegurosEmbarque("emb-1")).rejects.toThrow(/Moneda de seguro no soportada/);
  });
});
