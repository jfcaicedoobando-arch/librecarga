import { describe, expect, it } from "vitest";
import { escalonMasBarato, pesoTasable } from "@/features/costeo/domain/tarifaPorPeso";
import { calcularTotalComparableTarifa } from "@/features/costeo/domain/totalComparable";
import { buildConceptosFromCostos } from "@/features/cotizacion/domain/cotizacion.conceptos";
import { sincronizarVentasConCostos } from "@/features/cotizacion/domain/sincronizarVentasConCostos";
import { buildCostosLCLManual } from "@/features/cotizacion/domain/buildCostosLCLManual";
import { agruparProformasPendientes, totalesProformasSeleccionadas } from "@/features/proformas/domain";
import { esSalidaPendienteDeConfirmar } from "@/features/embarques/domain/salidaPendiente";
import { sugerirETA } from "@/features/embarques/domain/embarqueWizardRuta";
import { ultimoPorTipo } from "@/features/expediente/domain/expediente";
import { resumirCartera, resumirCxpPorPagar } from "@/features/bandejas/domain/aggregates";
import { EXCHANGE_RATES_FALLBACK } from "@/features/catalogos/services/exchangeRates";
import type { CosteoTarifaRecargo } from "@/features/costeo/types";
import type { FilaCostoLocal } from "@/features/cotizacion/types";

describe("Oleada 4 — regresión comercial, costeo y operaciones", () => {
  it("aéreo usa factor exacto IATA 1:6000 y escalonMasBarato maneja flete_base 0", () => {
    expect(pesoTasable(50, 1)).toBe(166.67);
    expect(escalonMasBarato([{ desde_kg: 45, precio: 4.5 }, { desde_kg: 100, precio: 3.8 }], 30, 0))
      .toEqual({ kgCobrados: 45, precio: 4.5 });
  });

  it("total_comparable normaliza recargos mixtos con TC DOF y marca fx_incompleto sin TC", () => {
    const recargos = [
      { id: "r1", tarifa_id: "t1", concepto: "THC", lado: "destino", monto: 4000, moneda: "MXN", incluido_en_total: true, base: "por_unidad" },
      { id: "r2", tarifa_id: "t1", concepto: "BAF", lado: "origen", monto: 100, moneda: "USD", incluido_en_total: true, base: "por_unidad" },
    ] as CosteoTarifaRecargo[];

    const conTc = calcularTotalComparableTarifa(2000, "USD", recargos, { usd: 20 });
    expect(conTc).toEqual({ recargos_total: 300, total_comparable: 2300, fx_incompleto: false });

    const sinTc = calcularTotalComparableTarifa(2000, "USD", recargos, {});
    expect(sinTc).toEqual({ recargos_total: 100, total_comparable: 2100, fx_incompleto: true });
  });

  it("respeta aplica_iva = false en costos MXN y sincroniza cambio de aplica_iva", () => {
    const costoExento: FilaCostoLocal = {
      origen_venta_id: "c1", concepto: "Peaje sin IVA", moneda: "MXN", proveedor: "P",
      cantidad: 1, costo_unitario: 100, precio_venta: 100, unidad_medida: "Servicio", aplica_iva: false,
    };
    const res = buildConceptosFromCostos([costoExento], 0.16);
    expect(res.mxn[0]).toMatchObject({ aplica_iva: false, tasa_iva_aplicada: 0, total: 100 });

    const actualizado = sincronizarVentasConCostos(
      [{ ...costoExento, aplica_iva: true }],
      [costoExento],
      res.mxn.map((v) => ({ ...v, origen_costo_id: "c1" })),
      0.16,
    );
    expect(actualizado.mxn[0]).toMatchObject({ aplica_iva: true, tasa_iva_aplicada: 0.16, total: 116 });
  });

  it("LCL manual aplica mínimo al costo además de la venta", () => {
    const filas = buildCostosLCLManual({
      lclFleteManual: { tarifaWM: 0, minimo: 250, diasLibresAlmacenaje: 0, consolidadorId: null },
      dimensiones: [{ largo_cm: 100, ancho_cm: 100, alto_cm: 50, piezas: 1, volumen_m3: 0.5 }],
      pesoKg: 100,
    });
    expect(filas[0]).toMatchObject({ costo_unitario: 250, precio_venta: 250 });
  });

  it("proformas sin embarque_id ordenan sin TypeError y suman sin deriva flotante", () => {
    const base = {
      numero: "P-1", expediente: "EXP-1", embarque_id: null, cliente_id: "c1",
      cliente_nombre: "Cliente", operador: null, dias_credito: 0, bl_master: null,
    };
    const grupos = agruparProformasPendientes([
      { ...base, id: "1", total_usd: 0.1, total_mxn: 0.1 },
      { ...base, id: "2", total_usd: 0.2, total_mxn: 0.2 },
    ]);
    expect(grupos).toHaveLength(1);
    expect(totalesProformasSeleccionadas(grupos[0].proformas, new Set(["1", "2"])))
      .toEqual({ usd: 0.3, mxn: 0.3 });
  });

  it("fechas UTC en salidaPendiente, sugerirETA, expediente CDMX, bandejas Decimal y eurEsFallback", () => {
    // esSalidaPendienteDeConfirmar conserva día UTC (salidaConfirmada.test.ts)
    expect(esSalidaPendienteDeConfirmar("Confirmado", "2026-10-01", new Date("2026-10-01T23:00:00Z"))).toBe(false);
    expect(esSalidaPendienteDeConfirmar("Confirmado", "2026-10-01", new Date("2026-10-02T01:00:00Z"))).toBe(true);
    expect(sugerirETA("2026-10-01", 5)).toBe("2026-10-06");
    expect(EXCHANGE_RATES_FALLBACK.eurEsFallback).toBe(true);

    const doc = ultimoPorTipo([
      { id: "a", tipo: "CSF", nombre: "A", archivo: "a.pdf", mime_type: null, tamano_bytes: null, fecha_documento: null, fecha_vencimiento: null, notas: null, created_at: "2026-10-02T01:00:00Z" },
      { id: "b", tipo: "CSF", nombre: "B", archivo: "b.pdf", mime_type: null, tamano_bytes: null, fecha_documento: "2026-10-01", fecha_vencimiento: null, notas: null, created_at: "2026-10-01T12:00:00Z" },
    ], "CSF");
    expect(doc?.id).toBe("a");

    const cartera = resumirCartera([
      { id: "1", moneda: "USD", saldo: 0.1, dias_vencido: 5 } as never,
      { id: "2", moneda: "USD", saldo: 0.2, dias_vencido: 5 } as never,
    ]);
    expect(cartera.saldosNativos.USD).toBe(0.3);
    expect(cartera.totalSaldo).toBe(0.3);

    const cxp = resumirCxpPorPagar([
      { id: "1", moneda: "MXN", saldo: 0.1, dias_para_vencer: 1, tipo_cambio_usd: null } as never,
      { id: "2", moneda: "MXN", saldo: 0.2, dias_para_vencer: 1, tipo_cambio_usd: null } as never,
    ]);
    expect(cxp.saldoMXN).toBe(0.3);
  });
});
