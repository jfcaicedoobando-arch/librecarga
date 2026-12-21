import { beforeEach, describe, expect, it, vi } from "vitest";
import { SELECT_COLS_ENTRANTES } from "../facturasEntrantes.types";
import {
  eliminarFacturaEntrante,
  listarFacturasEntrantesPendientes,
  listarFacturasEntrantesPorEmbarque,
  listarFacturasEntrantesPorEstado,
} from "../facturasEntrantes";

const db = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("@/services/__tests__/_supabaseChainMock");
  return createSupabaseMock();
});
const storage = vi.hoisted(() => ({ remove: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { ...db.supabase, storage: { from: () => storage } },
}));

/**
 * Regresión: la tabla `proveedores` NO tiene columna `origen`; la columna real
 * es `origen_proveedor`. Un select con `origen` rompe el buzón de facturas
 * entrantes con el error 42703 de Postgres.
 */
describe("SELECT_COLS_ENTRANTES", () => {
  it("pide origen_proveedor en el embed de proveedores", () => {
    expect(SELECT_COLS_ENTRANTES).toContain(
      "proveedores:proveedor_id(nombre, origen_proveedor)",
    );
  });

  it("no pide una columna `origen` suelta en proveedores", () => {
    expect(SELECT_COLS_ENTRANTES).not.toMatch(/proveedores:proveedor_id\([^)]*\borigen\b[^_]/);
  });
});

describe("Lecturas del buzón de facturas entrantes", () => {
  const tabla = "embarque_facturas_entrantes";
  beforeEach(() => db.resetResults());

  it("conserva el expediente y el proveedor extranjero aunque falten el XML y el UUID", async () => {
    const factura = {
      id: "f-1", embarque_id: "e-1", uuid_fiscal: null, xml_path: null, monto_declarado: 123.45,
      moneda_declarada: "USD", embarques: { expediente: "EXP-1", operador: null },
      proveedores: { nombre: "Naviera", origen_proveedor: "extranjero" },
    };
    db.setTableResult(tabla, { data: [factura], error: null });
    await expect(listarFacturasEntrantesPorEmbarque("e-1")).resolves.toEqual([factura]);
    const { ops, opArgs } = db.tableCalls[0];
    expect(opArgs[ops.indexOf("select")]).toEqual([SELECT_COLS_ENTRANTES]);
    expect(opArgs[ops.indexOf("eq")]).toEqual(["embarque_id", "e-1"]);
    expect(opArgs[ops.indexOf("is")]).toEqual(["deleted_at", null]);
  });

  it("prioriza pendientes antiguos e inicia el historial con el rechazo más reciente", async () => {
    const rechazo = { id: "f-2", estado: "rechazada", rechazo_motivo: "Falta soporte", proveedores: null };
    db.setTableResultOnce(tabla, { data: null, error: null });
    db.setTableResultOnce(tabla, { data: [rechazo], error: null });
    await expect(listarFacturasEntrantesPendientes(25)).resolves.toEqual([]);
    await expect(listarFacturasEntrantesPorEstado("rechazada")).resolves.toEqual([rechazo]);
    const [pendientes, historial] = db.tableCalls;
    for (const { ops, opArgs } of db.tableCalls) {
      expect(opArgs[ops.indexOf("select")]).toEqual([SELECT_COLS_ENTRANTES]);
      expect(opArgs[ops.indexOf("is")]).toEqual(["deleted_at", null]);
    }
    expect(pendientes.opArgs).toContainEqual(["estado", "por_capturar"]);
    expect(pendientes.opArgs).toContainEqual(["created_at", { ascending: true }]);
    expect(pendientes.opArgs).toContainEqual([25]);
    expect(historial.opArgs).toContainEqual(["estado", "rechazada"]);
    expect(historial.opArgs).toContainEqual(["created_at", { ascending: false }]);
    expect(historial.opArgs).toContainEqual([200]);
  });

  it("propaga un error del buzón en lugar de presentar una lista vacía", async () => {
    const error = { code: "42703", message: "Columna desconocida" };
    db.setTableResult(tabla, { data: null, error });
    await expect(listarFacturasEntrantesPendientes()).rejects.toBe(error);
  });
});

describe("Retiro del buzón", () => {
  const archivo = {
    id: "f-1", organization_id: "org-1", archivo_path: "org-1/doc.pdf", xml_path: "org-1/doc.xml",
  };
  beforeEach(() => {
    db.resetResults();
    storage.remove.mockReset();
  });

  it("retira los dos archivos una sola vez aunque se repita la solicitud", async () => {
    db.setRpcResult("retirar_factura_entrante", { data: null, error: null });
    storage.remove.mockResolvedValueOnce({ error: null });
    await eliminarFacturaEntrante(archivo);
    expect(db.rpcCalls).toEqual([{ fn: "retirar_factura_entrante", args: { p_documento_id: "f-1" } }]);
    db.setRpcResult("retirar_factura_entrante", { data: null, error: { message: "LC_NOT_FOUND: ya retirado" } });
    await eliminarFacturaEntrante(archivo);
    expect(storage.remove).toHaveBeenCalledExactlyOnceWith([archivo.archivo_path, archivo.xml_path]);
  });

  it("conserva el PDF de una factura sin XML cuando la RPC rechaza el retiro", async () => {
    const error = { message: "No se puede retirar un documento capturado" };
    db.setRpcResult("retirar_factura_entrante", { data: null, error });
    await expect(eliminarFacturaEntrante({ ...archivo, xml_path: null })).rejects.toBe(error);
    expect(storage.remove).not.toHaveBeenCalled();
  });
});
