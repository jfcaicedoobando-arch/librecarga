import { expect, it, vi } from "vitest";
import { fetchDocsFaltantesParaEstado } from "../docsFaltantes";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));

it("acepta una lista vacía confirmada", async () => {
  rpc.mockResolvedValueOnce({ data: [], error: null });
  await expect(fetchDocsFaltantesParaEstado("embarque-de-prueba", "Entregado")).resolves.toEqual([]);
});

it.each([null, [42]])("rechaza una respuesta sin lista de documentos comprobable: %s", async (data) => {
  rpc.mockResolvedValueOnce({ data, error: null });
  await expect(fetchDocsFaltantesParaEstado("embarque-de-prueba", "Entregado"))
    .rejects.toThrow("No se pudieron verificar los requisitos documentales.");
});
