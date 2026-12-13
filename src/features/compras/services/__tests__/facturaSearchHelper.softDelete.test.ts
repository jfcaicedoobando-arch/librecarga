import { beforeEach, describe, expect, it, vi } from "vitest";

const mock = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("@/services/__tests__/_supabaseChainMock");
  return createSupabaseMock();
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: mock.supabase }));

import { listarPagosProveedorGlobal } from "../pagosGlobal";
import { listarNotasCreditoGlobal } from "../notasCreditoGlobal";

beforeEach(() => { mock.tableCalls.length = 0; mock.resetResults(); });

describe.each([
  { tabla: "pagos_proveedor", listar: listarPagosProveedorGlobal },
  { tabla: "proveedor_notas_credito", listar: listarNotasCreditoGlobal },
])("$tabla", ({ tabla, listar }) => {
  it("OPE-07 resuelve coincidencias de facturas y proveedores vivos en una consulta con RLS", async () => {
    mock.setTableResult(tabla, { data: [], count: 0, error: null });
    await listar({ search: "Proveedor 1,001" }, "org-A");
    expect(mock.tableCalls).toHaveLength(1);
    const { ops, opArgs } = mock.tableCalls[0];
    expect(opArgs[ops.indexOf("select")][0]).toContain("por_nombre:proveedor_facturas(proveedor:proveedores!inner())");
    for (const campo of ["deleted_at", "por_folio.deleted_at", "por_nombre.deleted_at", "por_nombre.proveedor.deleted_at"]) {
      expect(opArgs).toContainEqual([campo, null]);
    }
    expect(opArgs).toContainEqual(["por_nombre.proveedor.nombre", "%Proveedor 1,001%"]);
    expect(opArgs).toContainEqual(["organization_id", "org-A"]);
    expect(opArgs).toContainEqual([expect.stringContaining("por_folio.not.is.null,por_nombre.not.is.null")]);
    expect(ops).not.toContain("in");
  });

  it("OPE-08 incluye la operación 20,001 al totalizar y desempata fechas por id", async () => {
    const total = 20_001;
    const fila = { monto: 1, moneda: "MXN" };
    for (let offset = 0; offset < total; offset += 1000) {
      const data = Array.from({ length: Math.min(1000, total - offset) }, (_, i) =>
        ({ ...fila, id: String(offset + i), monto: offset + i === 20_000 ? 75_000 : 1 }));
      mock.setTableResultOnce(tabla, { data, count: total, error: null });
    }
    const rows = await listar();
    expect(rows).toHaveLength(total);
    expect(rows.reduce((suma, r) => suma + r.monto, 0)).toBe(95_000);
    expect(mock.tableCalls).toHaveLength(21);
    expect(mock.tableCalls[20].opArgs).toContainEqual([20_000, 20_999]);
    expect(mock.tableCalls.every(c => c.opArgs.some((args, i) => c.ops[i] === "order" && args[0] === "id"))).toBe(true);
  });

  it("OPE-08 señala un histórico incompleto si desaparece el conteo o faltan páginas", async () => {
    mock.setTableResultOnce(tabla, { data: [], count: null, error: null });
    await expect(listar()).rejects.toThrow("Falta el conteo");
    mock.setTableResultOnce(tabla, { data: [], count: 7, error: null });
    await expect(listar()).rejects.toThrow("completar la lectura");
  });
});
