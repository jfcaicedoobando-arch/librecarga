import { describe, it, expect } from "vitest";
import {
  leerFiscalProforma,
  leerConceptosFiscalesProforma,
  totalesNativosProforma,
  leerAjusteConsolidacion,
} from "@/features/proformas/domain/proformaFiscal";
import { fiscalCotizacionFixture } from "@/test/fixtures/snapshotFiscalCotizacion";

describe("proformaFiscal", () => {
  it("leerFiscalProforma devuelve null para snapshots legacy y valida org, cliente y bloques en confirmados", () => {
    expect(leerFiscalProforma({ organization_id: "org-a", evaluacion_fiscal: null })).toBeNull();

    const snap = fiscalCotizacionFixture({ organization_id: "org-a", cliente_id: "cli-1" });
    expect(leerFiscalProforma({ organization_id: "org-a", cliente_id: "cli-1", evaluacion_fiscal: snap })).toEqual(snap);

    expect(() =>
      leerFiscalProforma({ organization_id: "org-otra", cliente_id: "cli-1", evaluacion_fiscal: snap }),
    ).toThrow("Revisa la evaluación fiscal guardada de la proforma.");

    expect(() =>
      leerFiscalProforma({
        organization_id: "org-a",
        cliente_id: "cli-1",
        evaluacion_fiscal: { ...snap, bloques: [] },
      }),
    ).toThrow("Revisa la evaluación fiscal guardada de la proforma.");
  });

  it("leerConceptosFiscalesProforma devuelve null en legacy y parsea conceptos aprobados en proformas confirmadas", () => {
    expect(leerConceptosFiscalesProforma({ organization_id: "org-a", evaluacion_fiscal: null })).toBeNull();

    const snap = fiscalCotizacionFixture({ organization_id: "org-a", cliente_id: "cli-1" });
    const conceptos = [
      { id: "c-1", descripcion: "Flete", cantidad: 1, precio_unitario: 200.8, moneda: "MXN", aplica_iva: true },
    ];
    expect(
      leerConceptosFiscalesProforma({
        organization_id: "org-a",
        cliente_id: "cli-1",
        evaluacion_fiscal: snap,
        conceptos_fiscales: conceptos,
      }),
    ).toEqual(conceptos);

    expect(() =>
      leerConceptosFiscalesProforma({
        organization_id: "org-a",
        cliente_id: "cli-1",
        evaluacion_fiscal: snap,
        conceptos_fiscales: [],
      }),
    ).toThrow();
  });

  it("totalesNativosProforma separa bloques USD y MXN y usa cero para monedas ausentes", () => {
    const res = totalesNativosProforma([
      { moneda: "USD", subtotal: 100, iva: 16, ret_isr: 0, ret_iva: 0, total: 116 },
    ]);
    expect(res).toEqual({
      subtotal_usd: 100,
      iva_usd: 16,
      total_usd: 116,
      subtotal_mxn: 0,
      iva_mxn: 0,
      total_mxn: 0,
    });
  });

  it("leerAjusteConsolidacion detecta ajustes pendientes, aprobados y omite diferencias en cero o no consolidadas", () => {
    const baseSnap = fiscalCotizacionFixture({ organization_id: "org-a", cliente_id: "cli-1" });
    const snapConAjuste = {
      ...baseSnap,
      ajustes_consolidacion: [{ moneda: "MXN" as const, anterior: 100, nuevo: 120, diferencia: 20 }],
    };

    expect(
      leerAjusteConsolidacion({
        organization_id: "org-a",
        cliente_id: "cli-1",
        es_consolidada: false,
        evaluacion_fiscal: snapConAjuste,
      }),
    ).toBeNull();

    expect(
      leerAjusteConsolidacion({
        organization_id: "org-a",
        cliente_id: "cli-1",
        es_consolidada: true,
        ajuste_consolidacion_aprobado_at: null,
        evaluacion_fiscal: snapConAjuste,
      }),
    ).toEqual({
      huella: baseSnap.conceptos_fingerprint,
      importes: [{ moneda: "MXN", anterior: 100, nuevo: 120, diferencia: 20 }],
      pendiente: true,
    });

    expect(
      leerAjusteConsolidacion({
        organization_id: "org-a",
        cliente_id: "cli-1",
        es_consolidada: true,
        ajuste_consolidacion_aprobado_at: "2026-10-15T12:00:00Z",
        evaluacion_fiscal: snapConAjuste,
      })?.pendiente,
    ).toBe(false);

    expect(
      leerAjusteConsolidacion({
        organization_id: "org-a",
        cliente_id: "cli-1",
        es_consolidada: true,
        evaluacion_fiscal: {
          ...baseSnap,
          ajustes_consolidacion: [{ moneda: "MXN", anterior: 100, nuevo: 100, diferencia: 0 }],
        },
      }),
    ).toBeNull();
  });
});
