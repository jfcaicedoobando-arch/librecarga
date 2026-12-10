import { beforeEach, describe, expect, it, vi } from "vitest";
import { contarCotizacionesPendientes, fetchPortalDocumentos, fetchPortalEventos } from "../queries";
import { fetchResumenSaldoFacturaPortal } from "../resumenSaldoFactura";

const mock = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("@/services/__tests__/_supabaseChainMock");
  return createSupabaseMock();
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: mock.supabase }));
beforeEach(() => mock.resetResults());

it("RO-001 un resumen sin saldo válido no confirma un saldo de cero", async () => {
  mock.setRpcResult("portal_factura_resumen_saldo", { data: [{ saldo: null }], error: null });
  expect(await fetchResumenSaldoFacturaPortal("fac")).toBeNull();
});

describe.each([
  { tabla: "documentos_embarque", leer: fetchPortalDocumentos, fecha: "created_at", asc: true },
  { tabla: "eventos_embarque", leer: fetchPortalEventos, fecha: "fecha", asc: false },
])("RO-005 paginación del expediente en $tabla", ({ tabla, leer, fecha, asc }) => {
  const primeras = Array.from({ length: 200 }, (_, i) => ({ id: String(i), [fecha]: "2026-12-01" }));
  it("recupera el registro 201 y desempata por id dentro del mismo embarque", async () => {
    mock.setTableResultOnce(tabla, { data: primeras, error: null });
    mock.setTableResultOnce(tabla, { data: [{ id: "ultimo" }], error: null });
    const filas = await leer("emb");
    expect(filas).toHaveLength(201);
    expect(filas.at(-1)?.id).toBe("ultimo");
    expect(mock.tableCalls).toHaveLength(2);
    mock.tableCalls.forEach(({ ops, opArgs }, i) => {
      expect(opArgs).toContainEqual(["embarque_id", "emb"]);
      expect(opArgs).toContainEqual(["deleted_at", null]);
      expect(opArgs.filter((_, index) => ops[index] === "order")).toEqual([[fecha, { ascending: asc }], ["id"]]);
      expect(opArgs.at(-1)).toEqual([i * 200, i * 200 + 199]);
    });
  });

  it("propaga el fallo de la página siguiente sin exponer el primer lote como completo", async () => {
    mock.setTableResultOnce(tabla, { data: primeras, error: null });
    mock.setTableResultOnce(tabla, { data: null, error: new Error("página 2") });
    await expect(leer("emb")).rejects.toThrow("página 2");
  });
});

describe("RO-009 conteo de propuestas que admiten aceptación", () => {
  it("consulta el total exacto sin recortar por la lista de 500 y conserva los filtros de vigencia y cliente", async () => {
    mock.setTableResult("cotizaciones", { data: null, error: null, count: 501 });
    expect(await contarCotizacionesPendientes(["a", "b", "a"], "2026-12-10")).toBe(501);
    const { opArgs, ops } = mock.tableCalls[0];
    expect(opArgs).toContainEqual(["id", { count: "exact", head: true }]);
    expect(opArgs).toContainEqual(["cliente_id", ["a", "b"]]);
    expect(opArgs).toContainEqual(["estado", "Enviada"]);
    expect(opArgs).toContainEqual(["deleted_at", null]);
    expect(opArgs).toContainEqual(["fecha_vigencia.is.null,fecha_vigencia.gte.2026-12-10"]);
    expect(ops).not.toContain("limit");
  });

  it("no devuelve cero si falla el conteo o si falta la respuesta", async () => {
    mock.setTableResultOnce("cotizaciones", { data: null, error: new Error("red"), count: null });
    mock.setTableResultOnce("cotizaciones", { data: null, error: null, count: null });
    await expect(contarCotizacionesPendientes(["a"], "2026-12-10")).rejects.toThrow("red");
    await expect(contarCotizacionesPendientes(["a"], "2026-12-10")).rejects.toThrow(/contar/);
  });

  it("no consulta sin clientes y descarta resultados parciales ante un fallo en otro lote", async () => {
    expect(await contarCotizacionesPendientes([], "2026-12-10")).toBe(0);
    expect(mock.tableCalls).toHaveLength(0);
    mock.setTableResultOnce("cotizaciones", { data: null, error: null, count: 5 });
    mock.setTableResultOnce("cotizaciones", { data: null, error: new Error("segundo lote") });
    const ids = Array.from({ length: 201 }, (_, i) => String(i));
    await expect(contarCotizacionesPendientes(ids, "2026-12-10")).rejects.toThrow("segundo lote");
  });
});
