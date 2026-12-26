import { beforeEach, expect, it, vi } from "vitest";

const mock = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("@/services/__tests__/_supabaseChainMock");
  return createSupabaseMock();
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: mock.supabase }));

import { fetchBitacora } from "..";

const filtros = { entidadId: "factura-a", organizationId: "org-a", historialPagoProveedor: true };
const tabla = "bitacora_actividad";

function evento(id: string, accion: string, entidad_id = "factura-a") {
  return {
    id, accion, entidad_id, created_at: "2026-12-10T18:00:00Z",
    modulo: "cxp", usuario_email: "contador@example.test", usuario_id: null, entidad_nombre: null, detalles: null,
  };
}

beforeEach(() => mock.resetResults());

it("FIN116-008/009 recupera pagos después de la fila 50 y conserva un evento por pago programado", async () => {
  const manuales = Array.from({ length: 50 }, (_, i) => evento(String(i), "pagar"));
  const baja = { ...evento("51", "eliminar_pago"), detalles: { monto: 100 } };
  mock.setTableResultOnce(tabla, { data: manuales, error: null });
  mock.setTableResultOnce(tabla, { data: [
    evento("reintento", "Ejecutó pago programado", "pago-1"),
    evento("original", "Ejecutó pago programado", "pago-1"),
  ], error: null });
  mock.setTableResult(tabla, { data: [baja], error: null });

  const res = await fetchBitacora(filtros);
  expect(res.total).toBe(52);
  expect(res.datos.filter((fila) => fila.entidad_id === "pago-1"))
    .toEqual([expect.objectContaining({ id: "original", accion: "pagar" })]);
  expect(res.datos).toContainEqual(baja);
  expect(res.datos[0]).toEqual({ ...manuales[0], detalles: {} });
  const [primera, programados, segunda] = mock.tableCalls.filter(({ table }) => table === tabla).map(({ ops, opArgs }) => (
    opArgs.filter((_, i) => ops[i] === "eq" || ops[i] === "range")
  ));
  expect(primera).toContainEqual(["entidad_id", "factura-a"]);
  expect(programados).toContainEqual(["detalles->>factura_id", "factura-a"]);
  expect(segunda).toContainEqual([50, 99]);
  for (const filtros of [primera, programados, segunda]) {
    expect(filtros).toContainEqual(["organization_id", "org-a"]);
  }
});

it("FIN116-010 propaga la página fallida aunque la primera tenga datos", async () => {
  const error = new Error("no se pudo leer la segunda página");
  mock.setTableResultOnce(tabla, {
    data: Array.from({ length: 50 }, (_, i) => evento(String(i), "pagar")), error: null,
  });
  mock.setTableResultOnce(tabla, { data: [], error: null });
  mock.setTableResult(tabla, { data: null, error });
  await expect(fetchBitacora(filtros)).rejects.toBe(error);
});

it("recupera correcciones por los IDs de pago de la factura y de la empresa activa", async () => {
  const registro = evento("registro", "pagar");
  const correccion = {
    ...evento("correccion", "corregir_pago_proveedor", "pago-de-factura"),
    modulo: "tesoreria", detalles: { anterior: "origen", nueva: "destino", motivo: "Cotejo del PDF" },
  };
  mock.setTableResultOnce(tabla, { data: [registro], error: null });
  mock.setTableResultOnce(tabla, { data: [], error: null });
  mock.setTableResult("pagos_proveedor", { data: [{ id: "pago-de-factura" }], error: null });
  mock.setTableResultOnce(tabla, { data: [correccion], error: null });

  const res = await fetchBitacora(filtros);
  expect(res.datos.map(e => e.id)).toEqual(["registro", "correccion"]);
  expect(res.datos.at(-1)?.detalles).toEqual(correccion.detalles);
  expect(mock.tableCalls.find(c => c.table === "pagos_proveedor")?.opArgs).toEqual(expect.arrayContaining([
    ["id"], ["organization_id", "org-a"], ["proveedor_factura_id", "factura-a"],
  ]));
  expect(mock.tableCalls.at(-1)?.opArgs).toEqual(expect.arrayContaining([
    ["organization_id", "org-a"], ["accion", "corregir_pago_proveedor"], ["entidad_id", ["pago-de-factura"]],
  ]));
});
