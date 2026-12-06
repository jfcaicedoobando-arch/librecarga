import { describe, it, expect, vi, beforeEach } from "vitest";
import type { CostoVersionado } from "@/features/cotizacion/services/versionado";

const mock = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("@/services/__tests__/_supabaseChainMock");
  return createSupabaseMock();
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: mock.supabase }));

import { completarCotizadosDesdeEmbarque } from "../reconciliacion3Columnas";
import { fetchReconciliacionEmbarque } from "../reconciliacionCostos";
import {
  estadoPagoConcepto,
  pagoBadgeClass,
} from "@/features/embarques/components/costos/grupoCostosProveedorHelpers";
import type { FilaReconciliacion } from "../reconciliacionCostos.tipos";

beforeEach(() => {
  mock.resetResults();
});

describe("P0 #2 · no duplicar flete cotizado desde conceptos_costo del embarque", () => {
  it("excluye filas originadas en cotización aunque el nombre del concepto difiera (ELIMP00039)", () => {
    const cotizados: CostoVersionado[] = [
      {
        id: "cc-1",
        cotizacion_id: "cot-1",
        version: 1,
        concepto: "Flete Internacional",
        proveedor: "Naviera",
        moneda: "MXN",
        cantidad: 1,
        costo_unitario: 50330.66,
        costo_total: 50330.66,
        precio_venta: 0,
        precio_total: 0,
      },
    ];

    const resultado = completarCotizadosDesdeEmbarque(cotizados, [
      {
        concepto: "Flete marítimo",
        moneda: "MXN",
        cotizado: 50330.66,
        origen: "cotizacion",
        cotizacion_costo_origen_id: "cc-1",
      },
      {
        concepto: "Seguro de carga",
        moneda: "MXN",
        cotizado: 1500,
        origen: "manual",
        cotizacion_costo_origen_id: null,
      },
    ]);

    expect(resultado).toHaveLength(2);
    expect(resultado.map((r) => r.concepto)).toEqual(["Flete Internacional", "Seguro de carga"]);
    const totalMxn = resultado.reduce((s, r) => s + Number(r.costo_total), 0);
    expect(totalMxn).toBeCloseTo(51830.66, 2);
  });

  it("fetchReconciliacionEmbarque preserva origen, cotizacion_costo_origen_id y saldos de v_proveedor_facturas_saldo", async () => {
    mock.setTableResult("conceptos_costo", {
      data: [
        {
          id: "c-1",
          embarque_id: "emb-1",
          concepto: "Flete",
          proveedor_nombre: "Naviera X",
          moneda: "MXN",
          monto: 50330.66,
          origen: "cotizacion",
          cotizacion_costo_origen_id: "cot-costo-1",
          estado_liquidacion: "pendiente",
        },
      ],
      error: null,
    });
    mock.setTableResult("proveedor_facturas", { data: [], error: null });
    mock.setTableResult("proveedor_facturas_conceptos", {
      data: [
        {
          monto: 50330.66,
          cantidad: 1,
          concepto_costo_id: "c-1",
          descripcion: "Flete",
          proveedor_facturas: {
            id: "pf-1",
            folio_interno: "FP-0001",
            folio_proveedor: "FAC-1",
            fecha_emision: "2026-10-01",
            fecha_vencimiento: "2026-10-30",
            estado: "Pendiente",
            estado_aprobacion: "aprobada",
            moneda: "MXN",
            tipo_cambio_usd: null,
            deleted_at: null,
          },
        },
      ],
      error: null,
    });
    mock.setTableResult("v_proveedor_facturas_saldo", {
      data: [{ proveedor_factura_id: "pf-1", pagado: 10000, notas_credito_aplicadas: 0, saldo: 40330.66 }],
      error: null,
    });

    const filas = await fetchReconciliacionEmbarque("emb-1");
    expect(filas).toHaveLength(1);
    expect(filas[0].origen).toBe("cotizacion");
    expect(filas[0].cotizacion_costo_origen_id).toBe("cot-costo-1");
    expect(filas[0].facturas[0].pagado).toBe(10000);
    expect(filas[0].facturas[0].saldo).toBe(40330.66);
    expect(estadoPagoConcepto(filas[0])).toBe("Parcial");
  });
});

describe("P2 · badge Parcial en estadoPagoConcepto", () => {
  const baseFila = (overrides: Partial<FilaReconciliacion> = {}): FilaReconciliacion => ({
    concepto_costo_id: "c-1",
    concepto: "Flete",
    proveedor_nombre: "Prov",
    moneda: "MXN",
    cotizado: 1000,
    real_facturado: 1000,
    diferencia: 0,
    desviacion_pct: 0,
    estado_liquidacion: "pendiente",
    estatus_renglon: "conciliado",
    facturas: [
      {
        proveedor_factura_id: "pf-1",
        folio_interno: "FP-1",
        folio_proveedor: "F1",
        fecha_emision: null,
        fecha_vencimiento: null,
        estatus_pago: "Pendiente",
        descripcion: null,
        monto: 1000,
        pagado: 0,
        notas_credito: 0,
        saldo: 1000,
      },
    ],
    ...overrides,
  });

  it("retorna Parcial cuando hay pago > 0.01 y saldo > 0.01", () => {
    const fila = baseFila({
      facturas: [
        { ...baseFila().facturas[0], pagado: 250, notas_credito: 0, saldo: 750 },
      ],
    });
    expect(estadoPagoConcepto(fila)).toBe("Parcial");
    expect(pagoBadgeClass("Parcial")).toContain("bg-info/15");
  });

  it("retorna Parcial cuando hay nota de crédito aplicada > 0.01 y saldo > 0.01", () => {
    const fila = baseFila({
      facturas: [
        { ...baseFila().facturas[0], pagado: 0, notas_credito: 100, saldo: 900 },
      ],
    });
    expect(estadoPagoConcepto(fila)).toBe("Parcial");
  });

  it("retorna Pendiente cuando pagado=0, nc=0 y saldo > 0.01", () => {
    expect(estadoPagoConcepto(baseFila())).toBe("Pendiente");
  });
});
