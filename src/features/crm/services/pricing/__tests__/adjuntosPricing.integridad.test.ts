import { File as NodeFile } from "node:buffer";
import { beforeEach, expect, it, vi } from "vitest";
const storage = vi.hoisted(() => ({ list: vi.fn(), upload: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { storage: { from: () => storage } } }));
import { listarAdjuntos, subirAdjunto } from "../adjuntosPricing";
import { esMsdsPricing } from "../msdsPricing";

beforeEach(() => vi.clearAllMocks());
it("COM-H03 conserva el prefijo validado y la extensión de un PDF con un nombre largo", async () => {
  storage.upload.mockResolvedValue({ error: null });
  await subirAdjunto("org", "sol", new NodeFile(["%PDF-1.7"], "MSDS-" + "x".repeat(130) + ".pdf", { type: "application/pdf" }) as File);
  const nombre = storage.upload.mock.calls[0][0].split("/").at(-1);
  expect(esMsdsPricing(nombre)).toBe(true);
  expect(nombre).toMatch(/^\d{13}-MSDS-.+\.pdf$/);
});
it("COM-H04 reconoce la MSDS en una segunda página y propaga errores de lectura", async () => {
  const file = { id: "id", name: "otro.pdf", metadata: { size: 8, mimetype: "application/pdf" } };
  const primera = { data: Array(100).fill(file), error: null };
  storage.list.mockResolvedValueOnce(primera).mockResolvedValueOnce({ data: [{ ...file, name: "MSDS-peligro.pdf" }], error: null });
  expect((await listarAdjuntos("org", "sol")).some(f => esMsdsPricing(f.nombre))).toBe(true);
  expect(storage.list).toHaveBeenLastCalledWith("org/sol", expect.objectContaining({ offset: 100 }));
  storage.list.mockResolvedValueOnce(primera).mockResolvedValueOnce({ data: null, error: new Error("lectura") });
  await expect(listarAdjuntos("org", "sol")).rejects.toThrow("lectura");
});
