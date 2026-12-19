import { beforeEach, describe, expect, it, vi } from "vitest";

const chainMock = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("@/services/__tests__/_supabaseChainMock");
  return createSupabaseMock();
});

vi.mock("@/integrations/supabase/client", () => ({ supabase: chainMock.supabase }));

import { sumarConceptosEnUsd } from "@/features/facturacion/domain/proyeccionFacturacion/conversion";
import { buildFilasProyeccion } from "@/features/facturacion/services/proyeccion/buildFilas";
import { listarNotasCreditoRecientes } from "@/features/facturacion/services/notasCredito";
import { fetchAnticiposProveedor } from "@/features/anticipos-proveedor/services/anticiposProveedorService";
import { fetchLiquidadoMxnPorMes } from "@/features/comisiones/services/liquidaciones";
import { cargarDofDelPeriodo, resolverTcHistorico } from "@/features/profit/services/estadoResultadosTc";
import { calcularFlujo } from "@/features/tesoreria/domain/resumenHelpers";
import { listarTraspasos } from "@/features/tesoreria/services/traspasos";

beforeEach(() => {
  chainMock.resetResults();
  chainMock.tableCalls.length = 0;
});

describe("auditR2 finanzas · conversiones, filtros y paginación", () => {
  it("sumarConceptosEnUsd exige tcConfiable (> 1) y no suma divisas desconocidas como MXN", () => {
    expect(sumarConceptosEnUsd([{ monto: 200, moneda: "MXN" }, { monto: 10, moneda: "USD" }], 1, 22)).toBe(10);
    expect(sumarConceptosEnUsd([{ monto: 100, moneda: "CAD" }, { monto: 200, moneda: "MXN" }], 20, 22)).toBe(10);
  });

  it("buildFilasProyeccion descarta tc <= 1 tanto del embarque como de tcFacturaPorExpediente", () => {
    const [fila] = buildFilasProyeccion(
      [{
        id: "e1", expediente: "EXP-1", cliente_nombre: "ACME", operador: "Op",
        eta: "2026-10-01", contenedor: null, tipo_cambio_usd: 1, tipo_cambio_eur: 1, tiene_proforma: false,
      }],
      new Map([["e1", [{ monto: 100, moneda: "USD" }]]]),
      new Map(),
      new Set(),
      { tcFacturaPorExpediente: new Map([["EXP-1", 1]]) },
    );
    expect(fila.tipo_cambio_usd).toBe(0);
    expect(fila.tipo_cambio_eur).toBe(0);
    expect(fila.sin_tc).toBe(true);
    expect(fila.venta_mxn).toBe(0);
  });

  it("listarNotasCreditoRecientes excluye facturas borradas lógicamente", async () => {
    chainMock.setTableResult("factura_notas_credito", { data: [], error: null });
    await listarNotasCreditoRecientes();
    expect(chainMock.tableCalls[0].opArgs).toContainEqual(["facturas.deleted_at", null]);
  });

  it("fetchAnticiposProveedor pagina con leerTodasLasPaginas y ordena por id", async () => {
    chainMock.setTableResult("anticipos_proveedor", {
      data: [{ id: "a1", proveedores: { nombre: "P1" }, embarques: { expediente: "EXP-1" } }],
      error: null,
    });
    const rows = await fetchAnticiposProveedor({ estado: "disponible" });
    expect(rows[0]).toMatchObject({ id: "a1", proveedor_nombre: "P1", embarque_expediente: "EXP-1" });
    const call = chainMock.tableCalls[0];
    expect(call.opArgs).toContainEqual(["id", { ascending: true }]);
    expect(call.opArgs).toContainEqual([0, 999]);
  });

  it("fetchLiquidadoMxnPorMes filtra por vendedora_id y excluye Cancelada", async () => {
    chainMock.setTableResult("liquidaciones_comision", { data: [{ total_mxn: 120.5 }], error: null });
    expect(await fetchLiquidadoMxnPorMes("2026-10", "v-1")).toBe(120.5);
    const call = chainMock.tableCalls[0];
    expect(call.opArgs).toContainEqual(["estado", "Cancelada"]);
    expect(call.opArgs).toContainEqual(["vendedora_id", "v-1"]);
  });

  it("estadoResultadosTc exige tcConfiable (> 1) en tasaValida y .gt(columna, 1)", async () => {
    chainMock.setTableResult("tipos_cambio_dof", { data: [], error: null });
    await cargarDofDelPeriodo("2026-10-01", "2026-10-31");
    expect(chainMock.tableCalls.some((c) => c.opArgs.some(([col, val]) => col === "usd_mxn" && val === 1))).toBe(true);
    expect(chainMock.tableCalls.some((c) => c.opArgs.some(([col, val]) => col === "eur_mxn" && val === 1))).toBe(true);
    const resolver = resolverTcHistorico([{ fecha: "2026-10-01", usd: 1, eur: 22 }]);
    expect(resolver("2026-10-05", "USD", 1)).toEqual({ usd: null, eur: null });
  });

  it("calcularFlujo no mete monedas desconocidas en el bucket MXN", () => {
    const flujo = calcularFlujo(
      [
        { id: "c1", numero: "F-1", cliente_nombre: "ACME", fecha_vencimiento: "2026-10-10", saldo: 500, moneda: "CAD" },
        { id: "c2", numero: "F-2", cliente_nombre: "ACME", fecha_vencimiento: "2026-10-10", saldo: 100, moneda: "MXN" },
      ],
      [
        { id: "p1", folio_proveedor: "FP-1", proveedor_nombre: "Prov", fecha_vencimiento: "2026-10-10", fecha_programada_pago: null, saldo: 300, moneda: "GBP" },
      ],
      () => true,
      { usdMxn: 20, eurMxn: 22 },
    );
    expect(flujo.por_cobrar_mxn).toBe(100);
    expect(flujo.por_pagar_mxn).toBe(0);
    expect(flujo.flujo_incompleto).toBe(true);
  });

  it("listarTraspasos usa unwrapOr y devuelve [] cuando data es null", async () => {
    chainMock.setTableResult("traspasos_bancarios", { data: null, error: null });
    expect(await listarTraspasos()).toEqual([]);
  });
});
