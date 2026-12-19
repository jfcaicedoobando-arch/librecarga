import { beforeEach, describe, expect, it, vi } from "vitest";

const { fromMock } = vi.hoisted(() => ({ fromMock: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: fromMock } }));

import { fetchAvanceDemoras, fetchDemorasBandeja } from "../demorasBandeja";

function chainFor(data: unknown, error: unknown = null) {
  const ops: Array<[string, ...unknown[]]> = [];
  const self: Record<string, unknown> = {
    select: (...a: unknown[]) => { ops.push(["select", ...a]); return self; },
    eq: (...a: unknown[]) => { ops.push(["eq", ...a]); return self; },
    is: (...a: unknown[]) => { ops.push(["is", ...a]); return self; },
    in: (...a: unknown[]) => { ops.push(["in", ...a]); return self; },
    order: (...a: unknown[]) => { ops.push(["order", ...a]); return self; },
    or: (...a: unknown[]) => { ops.push(["or", ...a]); return self; },
    range: (desde: number, hasta: number) => { ops.push(["range", desde, hasta]); return Promise.resolve({ data: Array.isArray(data) ? data.slice(desde, hasta + 1) : data, error }); },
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

    expect(costo.ops).toContainEqual(["is", "embarques.deleted_at", null]);
    expect(venta.ops).toContainEqual(["is", "embarques.deleted_at", null]);
    expect(costo.ops).not.toContainEqual(["is", "deleted_at", null]);
    expect(venta.ops).not.toContainEqual(["is", "deleted_at", null]);
    expect(String(costo.ops.find(([op]) => op === "select")?.[1])).toContain("embarques!conceptos_costo_embarque_id_fkey!inner(");
    expect(String(venta.ops.find(([op]) => op === "select")?.[1])).toContain("embarques!conceptos_venta_embarque_id_fkey!inner(");
    expect(res.map((d) => [d.id, d.estado, d.tipo])).toEqual([
      ["v-pen", "pendiente", "venta"],
      ["c-rej", "rechazada", "costo"],
    ]);
  });

  it("pide todas las páginas con estado y tenant antes del rango", async () => {
    const rows = Array.from({ length: 1001 }, (_, n) => ({ id: String(n), autorizacion_estado: "pendiente", embarque_id: "e1" }));
    const costos = chainFor(rows);
    fromMock.mockImplementation((tabla: string) => tabla === "conceptos_costo" ? costos.self : chainFor([]).self);
    expect(await fetchDemorasBandeja("org", "pendiente")).toHaveLength(1001);
    expect(costos.ops).toContainEqual(["eq", "organization_id", "org"]);
    expect(costos.ops).toContainEqual(["in", "autorizacion_estado", ["pendiente"]]);
    expect(costos.ops).toContainEqual(["range", 1000, 1999]);
  });

  it("cuenta toda la empresa sin limitarse a las filas de la bandeja", async () => {
    const innerSelects: string[] = [];
    const parentFilters: Array<[string, unknown]> = [];
    fromMock.mockImplementation((tabla: string) => {
      const query = {
        estado: "", count: null as number | null, error: null,
        select: (cols: string, options: unknown) => {
          expect(options).toEqual({ count: "exact", head: true });
          innerSelects.push(cols);
          return query;
        },
        eq: (key: string, value: string) => {
          if (key === "organization_id") expect(value).toBe("org");
          if (key === "autorizacion_estado") {
            query.estado = value;
            query.count = value === "pendiente" ? 700 : tabla === "conceptos_venta" ? 20 : 5;
          }
          return query;
        },
        is: (key: string, value: unknown) => {
          if (key === "embarques.deleted_at") {
            parentFilters.push([key, value]);
            return query;
          }
          expect([key, value]).toEqual(["deleted_at", null]); expect(query.estado).not.toBe("rechazada"); return query;
        },
      };
      return query;
    });
    expect(await fetchAvanceDemoras("org")).toEqual({ pendiente: 1400, autorizada: 25, rechazada: 25, total: 1450, porcentaje: 3 });
    expect(innerSelects).toHaveLength(6);
    expect(innerSelects.every((s) => s.includes("!inner("))).toBe(true);
    expect(parentFilters).toHaveLength(6);
  });

  it("propaga el error si falla conceptos_costo o conceptos_venta", async () => {
    const boom = new Error("DB error");
    fromMock.mockImplementation((table: string) =>
      table === "conceptos_costo" ? chainFor(null, boom).self : chainFor([]).self,
    );
    await expect(fetchDemorasBandeja("org-1")).rejects.toThrow("DB error");
  });
});
