import { beforeEach, describe, expect, it, vi } from "vitest";

const { fromMock } = vi.hoisted(() => ({ fromMock: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: fromMock } }));

import { fetchDemorasBandeja } from "../demorasBandeja";

function chainFor(data: unknown, error: unknown = null) {
  const ops: Array<[string, ...unknown[]]> = [];
  const self: Record<string, unknown> = {
    select: (...a: unknown[]) => { ops.push(["select", ...a]); return self; },
    eq: (...a: unknown[]) => { ops.push(["eq", ...a]); return self; },
    is: (...a: unknown[]) => { ops.push(["is", ...a]); return self; },
    in: (...a: unknown[]) => { ops.push(["in", ...a]); return self; },
    order: (...a: unknown[]) => { ops.push(["order", ...a]); return self; },
    limit: (...a: unknown[]) => { ops.push(["limit", ...a]); return Promise.resolve({ data, error }); },
  };
  return { self, ops };
}

describe("fetchDemorasBandeja", () => {
  beforeEach(() => vi.clearAllMocks());

  it("incluye demoras rechazadas aunque tengan deleted_at y excluye otras borradas", async () => {
    const costo = chainFor([
      {
        id: "c-rej", autorizacion_estado: "rechazada", deleted_at: "2026-12-01T10:00:00Z",
        moneda: "USD", created_at: "2026-12-01T09:00:00Z", embarque_id: "emb-1",
        concepto: "Demoras puerto", monto: 450, embarques: { expediente: "EXP-1", cliente_nombre: "ACME" },
      },
      {
        id: "c-del", autorizacion_estado: "pendiente", deleted_at: "2026-12-01T10:00:00Z",
        moneda: "USD", created_at: "2026-12-01T08:00:00Z", embarque_id: "emb-1",
        concepto: "Demoras borrada", monto: 100, embarques: null,
      },
    ]);
    const venta = chainFor([
      {
        id: "v-pen", autorizacion_estado: "pendiente", deleted_at: null,
        moneda: "MXN", created_at: "2026-12-02T09:00:00Z", embarque_id: "emb-2",
        descripcion: "Demora venta", total: 1200, embarques: { expediente: "EXP-2", cliente_nombre: "Beta" },
      },
    ]);
    fromMock.mockImplementation((table: string) => (table === "conceptos_costo" ? costo.self : venta.self));

    const res = await fetchDemorasBandeja("org-1");

    expect(costo.ops.some(([op]) => op === "is")).toBe(false);
    expect(venta.ops.some(([op]) => op === "is")).toBe(false);
    expect(res.map((d) => [d.id, d.estado, d.tipo])).toEqual([
      ["v-pen", "pendiente", "venta"],
      ["c-rej", "rechazada", "costo"],
    ]);
  });

  it("propaga el error si falla conceptos_costo o conceptos_venta", async () => {
    const boom = new Error("DB error");
    fromMock.mockImplementation((table: string) =>
      table === "conceptos_costo" ? chainFor(null, boom).self : chainFor([]).self,
    );
    await expect(fetchDemorasBandeja("org-1")).rejects.toThrow("DB error");
  });
});
