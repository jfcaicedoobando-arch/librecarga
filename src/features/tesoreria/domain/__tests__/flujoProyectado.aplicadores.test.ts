import { describe, it, expect } from "vitest";
import {
  Exclusiones,
  aplicarCobranza,
  aplicarCxp,
  aplicarLiquidaciones,
} from "@/features/tesoreria/domain/flujoProyectado.aplicadores";
import type { SemanaFlujo } from "@/features/tesoreria/domain/flujoProyectado";
import type { CobranzaRow, CxpRow, LiquidacionRow } from "@/features/tesoreria/domain/resumen";

function makeSemana(): SemanaFlujo {
  return {
    semana_iso: "2026-W41",
    inicio: "2026-10-01",
    fin: "2026-10-31",
    entradas_mxn: 0,
    salidas_mxn: 0,
    flujo_neto_mxn: 0,
    saldo_proyectado_mxn: 0,
    detalle_entradas: [],
    detalle_salidas: [],
  };
}

describe("flujoProyectado.aplicadores", () => {
  it("Exclusiones acumula montos no convertibles por moneda normalizada a mayúsculas", () => {
    const ex = new Exclusiones();
    expect(ex.incompleto).toBe(false);
    ex.registrar(100, "usd");
    ex.registrar(50, "USD");
    ex.registrar(25, "eur");
    expect(ex.incompleto).toBe(true);
    expect(ex.porMoneda).toEqual({ USD: 150, EUR: 25 });
  });

  it("aplicarCobranza suma entradas convertidas, omite saldos <= 0 o fuera de ventana y registra exclusiones sin TC", () => {
    const sem = makeSemana();
    const ex = new Exclusiones();
    const inWindow = (iso: string | null) => (iso === "2026-10-10" ? sem : null);
    const rows = [
      { id: "c1", numero: "F-1", cliente_nombre: "ACME", saldo: 0, moneda: "MXN", tipo_cambio: 1, fecha_vencimiento: "2026-10-10" },
      { id: "c2", numero: "F-2", cliente_nombre: "ACME", saldo: 500, moneda: "MXN", tipo_cambio: 1, fecha_vencimiento: "2026-11-10" },
      { id: "c3", numero: "F-3", cliente_nombre: "ACME", saldo: 100, moneda: "USD", tipo_cambio: 20, fecha_vencimiento: "2026-10-10" },
      { id: "c4", numero: "F-4", cliente_nombre: "ACME", saldo: 80, moneda: "USD", tipo_cambio: null, fecha_vencimiento: "2026-10-10" },
    ] as unknown as CobranzaRow[];

    aplicarCobranza(rows, inWindow, ex);

    expect(sem.entradas_mxn).toBe(2000);
    expect(sem.detalle_entradas).toHaveLength(1);
    expect(sem.detalle_entradas[0]).toMatchObject({ id: "c3", concepto: "F-3 · ACME", monto_mxn: 2000 });
    expect(ex.incompleto).toBe(true);
    expect(ex.porMoneda).toEqual({ USD: 80 });
  });

  it("aplicarCxp prioriza fecha_programada_pago sobre fecha_vencimiento y excluye filas sin TC", () => {
    const sem = makeSemana();
    const ex = new Exclusiones();
    const inWindow = (iso: string | null) => (iso === "2026-10-12" ? sem : null);
    const rows = [
      {
        id: "p1", folio_proveedor: "FP-1", proveedor_nombre: "Naviera",
        saldo: 1000, moneda: "MXN", tipo_cambio_usd: null,
        fecha_programada_pago: "2026-10-12", fecha_vencimiento: "2026-11-01",
      },
      {
        id: "p2", folio_proveedor: "FP-2", proveedor_nombre: "Agente",
        saldo: 50, moneda: "USD", tipo_cambio_usd: null,
        fecha_programada_pago: null, fecha_vencimiento: "2026-10-12",
      },
      {
        id: "p3", folio_proveedor: "FP-3", proveedor_nombre: "SinFecha",
        saldo: 500, moneda: "MXN", tipo_cambio_usd: null,
        fecha_programada_pago: null, fecha_vencimiento: null,
      },
    ] as unknown as CxpRow[];

    aplicarCxp(rows, inWindow, ex);

    expect(sem.salidas_mxn).toBe(1000);
    expect(sem.detalle_salidas[0]).toMatchObject({ id: "p1", fecha_vencimiento: "2026-10-12", monto_mxn: 1000 });
    expect(ex.porMoneda).toEqual({ USD: 50 });
  });

  it("aplicarLiquidaciones proyecta el día 5 del mes siguiente y omite periodos mal formados", () => {
    const sem = makeSemana();
    const inWindow = (iso: string | null) => (iso === "2026-10-05" ? sem : null);
    const rows = [
      { id: "l1", periodo: "2026-09", total_mxn: 3450 },
      { id: "l2", periodo: "invalido", total_mxn: 999 },
      { id: "l3", periodo: "2026-10", total_mxn: 500 }, // vence 2026-11-05 (fuera de ventana)
    ] as unknown as LiquidacionRow[];

    aplicarLiquidaciones(rows, inWindow);

    expect(sem.salidas_mxn).toBe(3450);
    expect(sem.detalle_salidas).toEqual([
      {
        id: "l1",
        concepto: "Liquidación comisión 2026-09",
        monto_mxn: 3450,
        fecha_vencimiento: "2026-10-05",
        moneda: "MXN",
      },
    ]);
  });
});
