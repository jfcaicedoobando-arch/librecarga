import { beforeEach, describe, expect, it, vi } from "vitest";

const { ops, result } = vi.hoisted(() => ({
  ops: [] as Array<[string, ...unknown[]]>,
  result: { data: { id: "c1" } as unknown, error: null as unknown },
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => {
      ops.push(["from", table]);
      const chain = {
        update: (p: unknown) => { ops.push(["update", p]); return chain; },
        eq: (k: string, v: unknown) => { ops.push(["eq", k, v]); return chain; },
        is: (k: string, v: unknown) => { ops.push(["is", k, v]); return chain; },
        select: (c: string) => { ops.push(["select", c]); return chain; },
        maybeSingle: () => Promise.resolve(result),
      };
      return chain;
    },
  },
}));

import { actualizarDemorasContenedor } from "../demoras";

describe("actualizarDemorasContenedor", () => {
  beforeEach(() => {
    ops.length = 0;
    result.data = { id: "c1" };
    result.error = null;
  });

  it("filtra deleted_at IS NULL y solicita id con maybeSingle", async () => {
    await actualizarDemorasContenedor("c1", { dias_libres_override: 5 });
    expect(ops).toContainEqual(["from", "embarque_contenedores"]);
    expect(ops).toContainEqual(["eq", "id", "c1"]);
    expect(ops).toContainEqual(["is", "deleted_at", null]);
    expect(ops).toContainEqual(["select", "id"]);
  });

  it("lanza error si no se actualizó ninguna fila viva", async () => {
    result.data = null;
    await expect(actualizarDemorasContenedor("c1", { dias_libres_override: 5 })).rejects.toThrow(/no existe|eliminado/i);
  });

  it("actualizarDemorasContenedor propaga errores de la base de datos", async () => {
    result.error = new Error("RLS denied");
    await expect(actualizarDemorasContenedor("c1", { dias_libres_override: 5 })).rejects.toThrow("RLS denied");
  });
});
