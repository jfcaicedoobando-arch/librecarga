import { describe, expect, it, vi } from "vitest";
import { impuestosLineaNC, factorTotalNC, problemaLineaNC } from "@/features/facturacion/utils/impuestosNotaCredito";
import { calcularTopeAplicable } from "@/features/anticipos-proveedor/domain/topeAplicacionAnticipo";
import { sugerirDiferenciaCambiaria } from "@/features/cxp/services/pagoDiferenciaCambiaria";
import { leyendaTcCorte, valuarFactura } from "@/features/reportes/cartera/domain/agingCartera";
import { calcularKPIsComisiones } from "@/features/comisiones/services/devengadas";
import { montosCuadran } from "@/features/tesoreria/domain/conciliacionMonto";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

describe("Wave 3 · Finance, Fiscal & Treasury fixes", () => {
  it("impuestosNotaCredito usa Decimal y rechaza retenciones en no_objeto", () => {
    const res = impuestosLineaNC({
      cantidad: 1,
      precio_unitario: 100.75,
      tipo_iva: "gravado_16",
      tasa_iva: 0.16,
      tasa_ret_isr: 0.1,
      tasa_ret_iva: 0.04,
    });
    expect(res.total).toBe(102.76);
    expect(factorTotalNC({ tipo_iva: "gravado_16", tasa_ret_isr: 0.1, tasa_ret_iva: 0.04 })).toBe(1.02);
    expect(problemaLineaNC({ tipo_iva: "no_objeto", tasa_iva: 0, tasa_ret_isr: 0.1 })).toContain("retenciones");
  });

  it("evita truncado IEEE-754 en topeAplicacionAnticipo y diferencia cambiaria", () => {
    const r = calcularTopeAplicable({
      disponible: 19.99,
      monedaAnticipo: "USD",
      saldoFactura: 500,
      monedaFactura: "MXN",
      tc: { usdMxn: 20 },
    });
    expect(r.tope).toBe(19.99);
    expect(sugerirDiferenciaCambiaria({ montoEnMonedaFactura: 100, tcPago: 20.15, tcFactura: 20.1 })).toBe(5);
  });

  it("agingCartera muestra EUR cuando existe en TC de corte y acumula exacto", () => {
    const fila = valuarFactura(
      {
        id: "1",
        folio: "F1",
        contraparte: "A",
        expediente: "E1",
        moneda: "EUR",
        saldo: 100.1,
        fechaEmision: "2026-10-01",
        fechaVencimiento: null,
        tipoCambio: 20.1,
      },
      { usdMxn: 19.5, eurMxn: 21.25, fecha: "2026-10-10", exacto: true },
    );
    expect(fila.mxnHistorico).toBe(2012.01);
    expect(fila.mxnCorte).toBe(2127.13);
    expect(leyendaTcCorte({ usdMxn: 19.5, eurMxn: 21.25, fecha: "2026-10-10", exacto: true })).toContain("EUR/MXN 21.2500");
  });

  it("calcularKPIsComisiones suma sin drift flotante", () => {
    const kpis = calcularKPIsComisiones(
      [
        { created_at: "2026-10-05T12:00:00Z", estado: "Devengada", comision_mxn: 0.1 },
        { created_at: "2026-10-06T12:00:00Z", estado: "Devengada", comision_mxn: 0.2 },
      ],
      "2026-10",
    );
    expect(kpis.devengado_mes_mxn).toBe(0.3);
    expect(kpis.pendiente_liquidar_mxn).toBe(0.3);
  });

  it("montosCuadran rechaza NaN/Infinity", () => {
    expect(montosCuadran(Number.NaN, 100)).toBe(false);
    expect(montosCuadran(100, Number.POSITIVE_INFINITY)).toBe(false);
  });
});
