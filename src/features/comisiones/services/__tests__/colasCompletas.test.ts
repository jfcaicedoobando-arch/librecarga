import { beforeEach, expect, it, vi } from "vitest";
import { LOTE_PAGINADO } from "@/lib/supabase/paginado";
import { fetchProveedoresProvisionales } from "@/features/proveedor/services/altaProvisional";
import { fetchEmbarquesSinVendedora } from "../vendedoras";
import { fetchComisionesPendientes } from "../recalculoPendiente";

const mock = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("@/services/__tests__/_supabaseChainMock");
  return createSupabaseMock();
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: mock.supabase }));
beforeEach(() => mock.resetResults());

it("FIN-H04 conserva el embarque elegible si la primera página sólo contiene cuentas directas", async () => {
  const directos = Array.from({ length: LOTE_PAGINADO }, (_, i) => ({ id: String(i), clientes: { sin_comision: true } }));
  mock.setTableResultOnce("embarques", { data: directos, error: null });
  mock.setTableResultOnce("embarques", { data: [{ id: "pendiente", clientes: { sin_comision: false } }], error: null });
  const embarques = await fetchEmbarquesSinVendedora("org");
  expect(embarques.map(e => e.id)).toEqual(["pendiente"]);
  expect(mock.tableCalls[1].opArgs).toContainEqual([LOTE_PAGINADO, LOTE_PAGINADO * 2 - 1]);
  expect(mock.tableCalls[1].opArgs).toContainEqual(["organization_id", "org"]);
});

it("FIN-H04 conserva la comisión recalculable después de todos los cobros sin embarque", async () => {
  mock.setTableResultOnce("comisiones_recalculo_pendiente", {
    data: Array.from({ length: LOTE_PAGINADO }, (_, i) => ({ id: String(i), etapa: "consolidada_sin_embarque" })), error: null,
  });
  mock.setTableResultOnce("comisiones_recalculo_pendiente", { data: [{ id: "siguiente", etapa: "cobrado_mxn" }], error: null });
  const pendientes = await fetchComisionesPendientes("org");
  expect(pendientes.at(-1)?.id).toBe("siguiente");
  expect(mock.tableCalls[0].ops).not.toContain("limit");
});

it("FIN-H04 cuenta al provisional 51 y propaga un fallo posterior de paginación", async () => {
  mock.setTableResult("proveedores", { data: Array.from({ length: 51 }, (_, i) => ({ id: String(i) })), error: null });
  expect(await fetchProveedoresProvisionales("org")).toHaveLength(51);
  expect(mock.tableCalls[0].ops).not.toContain("limit");
  mock.setTableResultOnce("proveedores", { data: Array.from({ length: LOTE_PAGINADO }, () => ({ id: "p" })), error: null });
  mock.setTableResultOnce("proveedores", { data: null, error: { message: "Segunda página fallida" } });
  await expect(fetchProveedoresProvisionales("org")).rejects.toMatchObject({ message: "Segunda página fallida" });
});
