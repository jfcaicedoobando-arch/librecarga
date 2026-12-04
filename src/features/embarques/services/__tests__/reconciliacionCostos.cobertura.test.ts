import { describe, it, expect } from "vitest";
import {
  claveGrupoConciliacion,
  calcularPendientesConciliacion,
} from "@/features/embarques/services/reconciliacionCostos.cobertura";
import type { FilaReconciliacion } from "@/features/embarques/services/reconciliacionCostos.tipos";

function makeFila(overrides: Partial<FilaReconciliacion> = {}): FilaReconciliacion {
  return {
    embarque_id: "emb-1",
    moneda: "USD",
    cotizado: 1000,
    real_facturado: 0,
    estatus_renglon: "sin_match",
    ajuste_presupuestario: false,
    facturas: [],
    ...overrides,
  } as FilaReconciliacion;
}

describe("reconciliacionCostos.cobertura", () => {
  it("claveGrupoConciliacion construye la clave embarque|moneda tolerando embarque_id indefinido", () => {
    expect(claveGrupoConciliacion({ embarque_id: "emb-9", moneda: "MXN" })).toBe("emb-9|MXN");
    expect(claveGrupoConciliacion({ embarque_id: undefined, moneda: "USD" })).toBe("|USD");
  });

  it("calcularPendientesConciliacion suma faltantes individuales sin compensar excedentes de otras facturas", () => {
    const filas = [
      makeFila({ cotizado: 1000, real_facturado: 600, estatus_renglon: "parcial", facturas: [{ proveedor_factura_id: "f1", excluida: false }] as never }),
      makeFila({ cotizado: 500, real_facturado: 900, estatus_renglon: "excedente", facturas: [{ proveedor_factura_id: "f2", excluida: false }] as never }),
    ];
    const map = calcularPendientesConciliacion(filas);
    expect(map.get("emb-1|USD")).toEqual({ pendiente: 400, conceptos_pendientes: 1 });
  });

  it("calcularPendientesConciliacion ignora filas no_comparable y ajustes presupuestarios sin factura comparable", () => {
    const filas = [
      makeFila({ cotizado: 500, real_facturado: 0, estatus_renglon: "no_comparable" }),
      makeFila({ cotizado: 200, real_facturado: 0, ajuste_presupuestario: true, facturas: [] }),
    ];
    const map = calcularPendientesConciliacion(filas);
    expect(map.get("emb-1|USD")).toEqual({ pendiente: 500, conceptos_pendientes: 0 });
  });

  it("calcularPendientesConciliacion aplica ajuste negativo para reducir déficit y ajuste positivo contra excedente de la misma factura", () => {
    const fac = [{ proveedor_factura_id: "f-same", excluida: false }] as never;
    // Déficit de 200 cubierto por ajuste negativo de -200 => pendiente 0
    const resReduccion = calcularPendientesConciliacion([
      makeFila({ cotizado: 1000, real_facturado: 800, estatus_renglon: "parcial", facturas: fac }),
      makeFila({ cotizado: -200, real_facturado: 0, estatus_renglon: "sin_match", ajuste_presupuestario: true, facturas: fac }),
    ]);
    expect(resReduccion.get("emb-1|USD")).toEqual({ pendiente: 0, conceptos_pendientes: 0 });

    // Excedente de 150 + ampliación de +250 => pendiente 100
    const resAmpliacion = calcularPendientesConciliacion([
      makeFila({ cotizado: 1000, real_facturado: 1150, estatus_renglon: "excedente", facturas: fac }),
      makeFila({ cotizado: 250, real_facturado: 0, estatus_renglon: "sin_match", ajuste_presupuestario: true, facturas: fac }),
    ]);
    expect(resAmpliacion.get("emb-1|USD")).toEqual({ pendiente: 100, conceptos_pendientes: 1 });
  });

  it("calcularPendientesConciliacion conserva déficit y suma ampliación positiva cuando la cohorte mezcla signos", () => {
    const fac = [{ proveedor_factura_id: "f-mix", excluida: false }] as never;
    const res = calcularPendientesConciliacion([
      makeFila({ cotizado: 100, real_facturado: 60, estatus_renglon: "parcial", facturas: fac }),
      makeFila({ cotizado: -50, real_facturado: -50, estatus_renglon: "conciliado", facturas: fac }),
      makeFila({ cotizado: 30, real_facturado: 0, estatus_renglon: "sin_match", ajuste_presupuestario: true, facturas: fac }),
    ]);
    expect(res.get("emb-1|USD")).toEqual({ pendiente: 70, conceptos_pendientes: 2 });
  });
});
