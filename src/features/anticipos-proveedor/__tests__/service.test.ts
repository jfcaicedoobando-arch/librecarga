import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  registrarAnticipo,
  aplicarAnticipo,
  cancelarAnticipo,
  fetchAnticiposDisponibles,
  fetchAnticiposPorEmbarque,
  fetchAnticiposProveedor,
  fetchAplicacionesPorFactura,
  fetchAplicadoEnEmbarque,
} from "../services/anticiposProveedorService";
import { supabase } from "@/integrations/supabase/client";

const rpc = vi.hoisted(() => vi.fn());
const db = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("@/services/__tests__/_supabaseChainMock");
  return createSupabaseMock();
});

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc,
    from: db.supabase.from,
  },
}));

const VALID_UUID = "00000000-0000-0000-0000-000000000000";

describe("AnticiposProveedor Service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.resetResults();
  });

  it("registrarAnticipo llama a la RPC correcta", async () => {
    const mockData = { id: VALID_UUID, monto: 100 };
    rpc.mockResolvedValueOnce({ data: mockData, error: null });

    const result = await registrarAnticipo({
      proveedorId: VALID_UUID,
      monto: 100,
      moneda: "MXN"
    });

    expect(supabase.rpc).toHaveBeenCalledWith("registrar_anticipo_proveedor", expect.any(Object));
    expect(result).toEqual(mockData);
  });

  it("aplicarAnticipo valida monto positivo", async () => {
    await expect(aplicarAnticipo(VALID_UUID, VALID_UUID, -10)).rejects.toThrow(/monto/i);
  });

  it("reenvía la misma clave, importe y fecha al reintentar una aplicación en USD", async () => {
    const factura = "00000000-0000-0000-0000-000000000002";
    const request = "00000000-0000-0000-0000-000000000003";
    const data = {
      id: "aplicacion-1", anticipo_id: VALID_UUID, proveedor_factura_id: factura,
      monto_aplicado: 37.51, moneda_aplicada: "USD", fecha_aplicacion: "2026-06-12",
    };
    rpc.mockRejectedValueOnce(new Error("Respuesta perdida"));
    rpc.mockResolvedValueOnce({ data, error: null, status: 200, statusText: "OK", count: null });
    const aplicar = () => aplicarAnticipo(VALID_UUID, factura, data.monto_aplicado, data.fecha_aplicacion, request);
    await expect(aplicar()).rejects.toThrow("Respuesta perdida");
    await expect(aplicar()).resolves.toEqual(data);
    const llamada = ["aplicar_anticipo_a_factura", {
      p_anticipo_id: VALID_UUID, p_factura_id: factura, p_monto: 37.51, p_fecha_aplicacion: "2026-06-12", p_request_id: request,
    }];
    expect(rpc.mock.calls).toEqual([llamada, llamada]);
  });

  it("cancelarAnticipo requiere motivo mínimo", async () => {
    await expect(cancelarAnticipo(VALID_UUID, "no")).rejects.toThrow(/motivo/i);
  });

  it("bandeja y expediente conservan la moneda, el saldo y el proveedor del anticipo", async () => {
    const fila = {
      id: "a-1", moneda: "USD", saldo_disponible: 23.47,
      proveedores: { nombre: "Naviera" }, embarques: { expediente: "EXP-1" },
    };
    db.setTableResult("anticipos_proveedor", { data: [fila], error: null });
    const esperado = [{ ...fila, proveedor_nombre: "Naviera", embarque_expediente: "EXP-1" }];
    await expect(fetchAnticiposProveedor({ proveedorId: "p-1" })).resolves.toEqual(esperado);
    await expect(fetchAnticiposPorEmbarque("e-1")).resolves.toEqual(esperado);
    expect(db.tableCalls[0].opArgs).toContainEqual(["proveedor_id", "p-1"]);
    expect(db.tableCalls[1].opArgs).toContainEqual(["embarque_id", "e-1"]);
    for (const consulta of db.tableCalls) expect(consulta.opArgs).toContainEqual(["deleted_at", null]);
  });

  it("incluye anticipos parciales sin expediente sólo cuando queda saldo positivo", async () => {
    const fila = {
      id: "a-2", estado: "aplicado_parcial", saldo_disponible: 0.01, proveedores: null, embarques: null,
    };
    db.setTableResult("anticipos_proveedor", { data: [fila], error: null });
    await expect(fetchAnticiposDisponibles("p-1")).resolves.toEqual([
      { ...fila, proveedor_nombre: null, embarque_expediente: null },
    ]);
    const { ops, opArgs } = db.tableCalls[0];
    expect(opArgs[ops.indexOf("eq")]).toEqual(["proveedor_id", "p-1"]);
    expect(opArgs[ops.indexOf("in")]).toEqual(["estado", ["disponible", "aplicado_parcial"]]);
    expect(opArgs[ops.indexOf("gt")]).toEqual(["saldo_disponible", 0]);
    expect(opArgs[ops.indexOf("is")]).toEqual(["deleted_at", null]);
  });

  it("el detalle sólo consulta aplicaciones vigentes de una factura identificada", async () => {
    await expect(fetchAplicacionesPorFactura("")).resolves.toEqual([]);
    expect(db.tableCalls).toHaveLength(0);
    const aplicacion = { anticipo_id: "a-1", proveedor_factura_id: "f-1", monto_aplicado: 18.51 };
    db.setTableResult("anticipos_aplicaciones", { data: [aplicacion], error: null });
    await expect(fetchAplicacionesPorFactura("f-1")).resolves.toEqual([aplicacion]);
    const { ops, opArgs } = db.tableCalls[0];
    expect(opArgs[ops.indexOf("eq")]).toEqual(["proveedor_factura_id", "f-1"]);
    expect(opArgs[ops.indexOf("is")]).toEqual(["deleted_at", null]);
  });

  it("fetchAplicadoEnEmbarque filtra facturas de proveedor eliminadas", async () => {
    db.setTableResult("anticipos_aplicaciones", {
      data: [{ anticipo_id: "a-1", monto_aplicado: 50, proveedor_facturas: { embarque_id: "e-1" } }],
      error: null,
    });
    const out = await fetchAplicadoEnEmbarque("e-1");
    expect(out).toEqual({ "a-1": 50 });
    const { ops, opArgs } = db.tableCalls[0];
    expect(opArgs.filter((_, i) => ops[i] === "is")).toEqual(expect.arrayContaining([
      ["proveedor_facturas.deleted_at", null], ["deleted_at", null],
    ]));
  });
});
