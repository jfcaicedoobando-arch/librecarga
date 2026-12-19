import { describe, it, expect, vi, beforeEach } from "vitest";
const mock = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("@/services/__tests__/_supabaseChainMock");
  return createSupabaseMock();
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: mock.supabase }));

import { fetchHuecoFacturacion } from "@/features/facturacion/services/huecoFacturacion";
import { fetchHuecoFacturacionCount } from "@/features/facturacion/services/huecoFacturacion/fetchSources";
import { FACTURA_ESTADOS_VIVOS_HUECO } from "@/features/facturacion/services/huecoFacturacion/constants";

const HOY = new Date("2026-06-15T12:00:00Z");

function emb(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id, expediente: `EXP-${id}`, cliente_nombre: "ACME", operador: "Op",
    etd: "2026-06-01", eta: "2026-06-20", bl_master: "BLM", bl_house: "BLH",
    tipo_cambio_usd: 20, tipo_cambio_eur: 22,
    ...overrides,
  };
}

beforeEach(() => {
  mock.tableCalls.length = 0;
  mock.rpcCalls.length = 0;
});

describe("fetchHuecoFacturacion", () => {
  it("sirve el contador sin descargar ninguna fila del hueco", async () => {
    mock.setRpcResult("hueco_facturacion_count", { data: 6, error: null });
    await expect(fetchHuecoFacturacionCount("org-1")).resolves.toBe(6);
    expect(mock.rpcCalls).toHaveLength(1);
    expect(mock.rpcCalls[0].args).toEqual({ p_organization_id: "org-1" });
    expect(mock.tableCalls).toHaveLength(0);
  });

  it("devuelve resultado vacío cuando no hay embarques que superen el umbral", async () => {
    mock.setTableResult("embarques", { data: [], error: null });
    const r = await fetchHuecoFacturacion({ organizationId: "org-1", hoy: HOY });
    expect(r).toEqual({ filas: [], totalEmbarques: 0, totalUsd: 0, totalMxn: 0 });
  });

  it("excluye embarques con bridge activo y cualquier estado vivo", async () => {
    mock.setTableResult("embarques", { data: [emb("a"), emb("b")], error: null });
    mock.setTableResult("conceptos_venta", {
      data: [
        { embarque_id: "a", total: 100, moneda: "USD" },
        { embarque_id: "b", total: 200, moneda: "MXN" },
      ],
      error: null,
    });
    mock.setTableResult("factura_embarques", {
      data: [{ embarque_id: "a" }],
      error: null,
    });
    mock.setTableResult("facturas", { data: [], error: null });
    const r = await fetchHuecoFacturacion({ organizationId: "org-1", hoy: HOY });
    expect(r.totalEmbarques).toBe(1);
    expect(r.filas[0].expediente).toBe("EXP-b");
    const bridgeCall = mock.tableCalls.find((c) => c.table === "factura_embarques");
    expect(bridgeCall?.opArgs).toContainEqual(["facturas.estado", FACTURA_ESTADOS_VIVOS_HUECO]);
    expect(bridgeCall?.opArgs).toContainEqual(["facturas.deleted_at", null]);
  });

  it("pagina y divide en chunks >200 tanto bridge como fallback legacy", async () => {
    const id = (i: number) => `e-${String(i).padStart(3, "0")}`;
    const lista = Array.from({ length: 205 }, (_, i) => emb(id(i)));
    mock.setTableResult("embarques", { data: lista, error: null });
    mock.setTableResult("conceptos_venta", { data: [], error: null });
    mock.setTableResultOnce("factura_embarques", {
      data: Array.from({ length: 1000 }, (_, i) => ({ embarque_id: id(i % 200) })),
      error: null,
    });
    mock.setTableResultOnce("factura_embarques", {
      data: [{ embarque_id: id(199) }],
      error: null,
    });
    mock.setTableResultOnce("factura_embarques", { data: [{ embarque_id: id(204) }], error: null });
    mock.setTableResult("facturas", { data: [], error: null });
    const r = await fetchHuecoFacturacion({ organizationId: "org-1", hoy: HOY });
    expect(r.totalEmbarques).toBe(4);
    const bridgeCalls = mock.tableCalls.filter((c) => c.table === "factura_embarques");
    expect(bridgeCalls.length).toBeGreaterThanOrEqual(3);
    const facturasCalls = mock.tableCalls.filter((c) => c.table === "facturas");
    expect(facturasCalls.length).toBeGreaterThanOrEqual(2);
    for (const c of bridgeCalls) {
      expect(c.opArgs).toContainEqual(["facturas.deleted_at", null]);
      expect(c.ops).toContain("range");
    }
    for (const c of facturasCalls) expect(c.ops).toContain("range");
  });

  it("v13.301.46 — bridge activo con factura Pagada oculta al embarque", async () => {
    mock.setTableResult("embarques", { data: [emb("a")], error: null });
    mock.setTableResult("conceptos_venta", {
      data: [{ embarque_id: "a", total: 100, moneda: "USD", estado_facturacion: "facturado" }],
      error: null,
    });
    mock.setTableResult("factura_embarques", {
      data: [{ embarque_id: "a", facturas: { estado: "Pagada" } }],
      error: null,
    });
    mock.setTableResult("facturas", { data: [], error: null });
    const r = await fetchHuecoFacturacion({ organizationId: "org-1", hoy: HOY });
    expect(r.totalEmbarques).toBe(0);
  });

  it("v13.301.41 — factura Cancelada sin bridge activo NO oculta al embarque", async () => {
    mock.setTableResult("embarques", { data: [emb("a")], error: null });
    mock.setTableResult("conceptos_venta", {
      data: [{ embarque_id: "a", total: 100, moneda: "USD" }],
      error: null,
    });
    // Ni bridge ni fallback legacy (facturas Emitidas) devuelven resultados
    // → una factura cancelada sin sustituta no debe ocultar el embarque.
    mock.setTableResult("factura_embarques", { data: [], error: null });
    mock.setTableResult("facturas", { data: [], error: null });
    const r = await fetchHuecoFacturacion({ organizationId: "org-1", hoy: HOY });
    expect(r.totalEmbarques).toBe(1);
    expect(r.filas[0].expediente).toBe("EXP-a");
  });

  it("v13.301.41 — fallback legacy por expediente (factura Emitida sin bridge)", async () => {
    mock.setTableResult("embarques", { data: [emb("a"), emb("b")], error: null });
    mock.setTableResult("conceptos_venta", { data: [], error: null });
    mock.setTableResult("factura_embarques", { data: [], error: null });
    mock.setTableResult("facturas", {
      data: [{ expediente: "EXP-a" }],
      error: null,
    });
    const r = await fetchHuecoFacturacion({ organizationId: "org-1", hoy: HOY });
    expect(r.totalEmbarques).toBe(1);
    expect(r.filas[0].expediente).toBe("EXP-b");
    // Verifica que el fallback filtre por estados vivos y pdf no nulo.
    const facturasCall = mock.tableCalls.find((c) => c.table === "facturas");
    expect(facturasCall).toBeDefined();
    expect(facturasCall!.opArgs).toContainEqual(["estado", FACTURA_ESTADOS_VIVOS_HUECO]);
  });

  it("v13.301.46 — fallback legacy con factura Pagada oculta al embarque", async () => {
    mock.setTableResult("embarques", { data: [emb("a")], error: null });
    mock.setTableResult("conceptos_venta", {
      data: [{ embarque_id: "a", total: 30, moneda: "USD", estado_facturacion: "facturado" }],
      error: null,
    });
    mock.setTableResult("factura_embarques", { data: [], error: null });
    mock.setTableResult("facturas", { data: [{ expediente: "EXP-a", estado: "Pagada" }], error: null });
    const r = await fetchHuecoFacturacion({ organizationId: "org-1", hoy: HOY });
    expect(r.totalEmbarques).toBe(0);
  });

  it("calcula totales en USD/MXN sumando conceptos del embarque", async () => {
    mock.setTableResult("embarques", { data: [emb("a")], error: null });
    mock.setTableResult("conceptos_venta", {
      data: [
        { embarque_id: "a", total: 10, moneda: "USD" },
        { embarque_id: "a", total: 100, moneda: "MXN" },
      ],
      error: null,
    });
    mock.setTableResult("facturas", { data: [], error: null });
    const r = await fetchHuecoFacturacion({ organizationId: "org-1", hoy: HOY });
    expect(r.totalEmbarques).toBe(1);
    expect(r.totalMxn).toBeCloseTo(10 * 20 + 100, 2); // USD→MXN + MXN
    expect(r.totalUsd).toBeCloseTo(10 + 100 / 20, 2);
    expect(mock.tableCalls.filter((c) => c.table === "conceptos_venta")).toHaveLength(1);
  });

  it("ordena filas por diasDesdeEta descendente", async () => {
    mock.setTableResult("embarques", {
      data: [emb("nuevo", { eta: "2026-06-10" }), emb("viejo", { eta: "2026-05-01" })],
      error: null,
    });
    mock.setTableResult("conceptos_venta", { data: [], error: null });
    mock.setTableResult("facturas", { data: [], error: null });
    const r = await fetchHuecoFacturacion({ organizationId: null, hoy: HOY });
    expect(r.filas.map((f) => f.embarque_id)).toEqual(["viejo", "nuevo"]);
  });

  it("v13.217.0 — el límite superior de ETA es hoy + 3 días", async () => {
    mock.setTableResult("embarques", { data: [], error: null });
    mock.setTableResult("conceptos_venta", { data: [], error: null });
    mock.setTableResult("facturas", { data: [], error: null });
    await fetchHuecoFacturacion({ organizationId: "org-1", hoy: HOY });
    const embarquesCall = mock.tableCalls.find((c) => c.table === "embarques");
    expect(embarquesCall).toBeDefined();
    const lteIdx = embarquesCall!.ops.indexOf("lte");
    expect(lteIdx).toBeGreaterThanOrEqual(0);
    // HOY = 2026-06-15 → límite = 2026-06-18
    expect(embarquesCall!.opArgs[lteIdx]).toEqual(["eta", "2026-06-18"]);
  });

  it("v13.301.42 — Fase C: concepto 'pendiente' re-surge sobre bridge activo", async () => {
    mock.setTableResult("embarques", { data: [emb("a")], error: null });
    mock.setTableResult("conceptos_venta", {
      data: [{ embarque_id: "a", total: 50, moneda: "USD", estado_facturacion: "pendiente", proforma_id: null, proformas: null }],
      error: null,
    });
    mock.setTableResult("factura_embarques", { data: [{ embarque_id: "a" }], error: null });
    mock.setTableResult("facturas", { data: [], error: null });
    const r = await fetchHuecoFacturacion({ organizationId: "org-1", hoy: HOY });
    expect(r.totalEmbarques).toBe(1);
    expect(r.filas[0].embarque_id).toBe("a");
  });

  it("v13.301.42 — Fase C: 'pendiente' re-surge sobre factura legacy por expediente", async () => {
    mock.setTableResult("embarques", { data: [emb("a")], error: null });
    mock.setTableResult("conceptos_venta", {
      data: [{ embarque_id: "a", total: 30, moneda: "USD", estado_facturacion: "pendiente", proforma_id: null, proformas: null }],
      error: null,
    });
    mock.setTableResult("factura_embarques", { data: [], error: null });
    mock.setTableResult("facturas", { data: [{ expediente: "EXP-a" }], error: null });
    const r = await fetchHuecoFacturacion({ organizationId: "org-1", hoy: HOY });
    expect(r.totalEmbarques).toBe(1);
  });

  it("v13.301.42 — Fase C: sin pendientes, el bridge sigue ocultando", async () => {
    mock.setTableResult("embarques", { data: [emb("a")], error: null });
    mock.setTableResult("conceptos_venta", {
      data: [{ embarque_id: "a", total: 50, moneda: "USD", estado_facturacion: "facturado", proforma_id: null, proformas: null }],
      error: null,
    });
    mock.setTableResult("factura_embarques", { data: [{ embarque_id: "a" }], error: null });
    mock.setTableResult("facturas", { data: [], error: null });
    const r = await fetchHuecoFacturacion({ organizationId: "org-1", hoy: HOY });
    expect(r.totalEmbarques).toBe(0);
  });

  it("excluye estados no contables (Cotización, Borrador, Cancelado) en embarques", async () => {
    mock.setTableResult("embarques", { data: [], error: null });
    await fetchHuecoFacturacion({ organizationId: "org-1", hoy: HOY });
    const embCall = mock.tableCalls.find((c) => c.table === "embarques");
    expect(embCall?.ops).toContain("not");
    expect(embCall?.opArgs).toContainEqual(["estado", "in", "(Cotización,Borrador,Cancelado)"]);
  });
});

