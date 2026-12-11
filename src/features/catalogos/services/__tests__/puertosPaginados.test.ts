import { expect, it, vi } from "vitest";
import { fetchPuertos } from "../puertos";

const { orden, paginas } = vi.hoisted(() => ({ orden: vi.fn(), paginas: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({
      select() { return this; }, eq() { return this; }, order(col: string) { orden(col); return this; }, range: paginas,
    }),
  },
}));
vi.mock("../catalogoOrgVisibilidad", () => ({ fetchDesactivadosOrg: async () => new Set(["500"]) }));

it("TR116-004 · el puerto 501 aparece en el buscador y se conserva la desactivación por empresa", async () => {
  const filas = Array.from({ length: 501 }, (_, i) => ({ id: String(i + 1), name: "Puerto " + (i + 1), activo: true }));
  paginas.mockImplementation((desde, hasta) => ({ data: filas.slice(desde, hasta + 1), error: null }));
  const activos = await fetchPuertos();
  expect(activos.at(-1)?.name).toBe("Puerto 501");
  expect(activos).toHaveLength(500);
  expect(orden.mock.calls.slice(0, 3).flat()).toEqual(["country", "name", "id"]);
  const administrativos = await fetchPuertos(true);
  expect(administrativos.at(-2)?.activoOrg).toBe(false);
  expect(administrativos.at(-1)?.activoOrg).toBe(true);
});
