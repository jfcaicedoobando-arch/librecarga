import { beforeEach, expect, it, vi } from "vitest";
import { fetchCierreLog } from "../cierre";
import {
  fetchConceptosCostoEmbarqueProveedor, fetchCostosProveedorEmbarque,
  fetchProveedoresDelEmbarque, fetchProveedoresForSelect,
} from "../queries/proveedores";

const m = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("@/services/__tests__/_supabaseChainMock");
  return createSupabaseMock();
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: m.supabase }));
beforeEach(() => m.resetResults());
function filas(tabla: string, data: unknown[]) {
  m.setTableResultOnce(tabla, { data, error: null });
}

it("OP116-004: el selector conserva el proveedor 1001 y desempata por id dentro de la misma empresa", async () => {
  filas("proveedores", Array.from({ length: 1000 }, (_, i) => ({ id: String(i), nombre: "Agencia" })));
  filas("proveedores", [{ id: "ultimo", nombre: "Agencia" }]);
  expect((await fetchProveedoresForSelect("org")).at(-1)?.id).toBe("ultimo");
  expect(m.tableCalls[1].opArgs).toEqual(expect.arrayContaining([
    ["organization_id", "org"], ["deleted_at", null], ["id"], [1000, 1999],
  ]));
});

it("OP116-004: deduplica el catálogo del embarque después de reunir todas las páginas", async () => {
  const proveedor = { proveedor_id: "A", proveedor_nombre: "Aéreo" };
  filas("conceptos_costo", Array(1000).fill(proveedor));
  filas("conceptos_costo", [proveedor, { proveedor_id: "B", proveedor_nombre: "Buque" }]);
  expect(await fetchProveedoresDelEmbarque("emb")).toEqual([{ id: "A", nombre: "Aéreo" }, { id: "B", nombre: "Buque" }]);
  expect(m.tableCalls[1].opArgs).toContainEqual(["embarque_id", "emb"]);
});

it("OP116-003: coteja el costo 501 y los siguientes sin sumar monedas distintas", async () => {
  filas("conceptos_costo", Array(1000).fill({ monto: 10, moneda: "MXN" }));
  filas("conceptos_costo", [{ monto: 7777, moneda: "MXN" }, { monto: 40, moneda: "USD" }]);
  expect(await fetchCostosProveedorEmbarque("emb", "prov")).toEqual({ MXN: 17777, USD: 40 });
  expect(m.tableCalls[1].opArgs).toContainEqual(["proveedor_id", "prov"]);
});

it("OP116-004: la última factura viva cubre el concepto incluso en otro lote y otra página", async () => {
  const ids = Array.from({ length: 201 }, (_, i) => ({ id: String(i) }));
  filas("conceptos_costo", ids);
  filas("conceptos_costo", ids);
  const cubierto = (id: string, estado: string) => ({
    concepto_costo_id: id, proveedor_facturas: { estado, deleted_at: null },
  });
  filas("proveedor_facturas_conceptos", Array(1000).fill(cubierto("0", "Cancelada")));
  filas("proveedor_facturas_conceptos", [cubierto("199", "Pagada")]);
  filas("proveedor_facturas_conceptos", [cubierto("200", "Vigente")]);
  const conceptos = await fetchConceptosCostoEmbarqueProveedor("emb", "prov");
  expect(conceptos.filter((r) => r.yaFacturado).map((r) => r.id)).toEqual(["199", "200"]);
  expect(m.tableCalls.at(-1)?.opArgs).toContainEqual(["concepto_costo_id", ["200"]]);
});

it("OP116-003: una página fallida no se presenta como costo completo", async () => {
  filas("conceptos_costo", Array(1000).fill({ monto: 10, moneda: "MXN" }));
  m.setTableResult("conceptos_costo", { data: null, error: new Error("Lectura incompleta") });
  await expect(fetchCostosProveedorEmbarque("emb", "prov")).rejects.toThrow("Lectura incompleta");
});

it("OP116-008: un error de la bitácora no equivale a historial vacío", async () => {
  filas("cierre_embarque_log", []);
  m.setTableResult("bitacora_actividad", { data: null, error: new Error("Bitácora no disponible") });
  await expect(fetchCierreLog("emb")).rejects.toThrow("Bitácora no disponible");
});
