import { expect, it, vi } from "vitest";
import { fetchEmbarquesPendientesAdmin } from "../embarquesPendientesAdmin";

const queries = vi.hoisted(() => ({ select: vi.fn(), limit: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: () => ({
    select: queries.select,
  }) },
}));

it("TAB-01 presenta los conteos completos y trae sólo diez detalles", async () => {
  const counts: Record<string, number> = { Entregado: 201, EIR: 1, "Por liquidar": 3 };
  queries.limit.mockResolvedValue({ data: [], error: null });
  queries.select.mockImplementation((_, opts?: { head: boolean }) => {
    if (opts?.head) return { eq: (_: string, estado: string) => ({
      is: async () => ({ count: counts[estado], error: null }),
    }) };
    const query = {
      in: () => query,
      is: () => query,
      order: () => query,
      limit: queries.limit,
    };
    return query;
  });
  expect(await fetchEmbarquesPendientesAdmin()).toEqual({
    entregadosCount: 201, eirCount: 1, porLiquidarCount: 3, topAntiguos: [],
  });
  expect(queries.select).toHaveBeenCalledWith("id", { count: "exact", head: true });
  expect(queries.limit).toHaveBeenCalledWith(10);
});
