/**
 * MNY-07 — un cobro con complemento de pago (REP) cancelado se conserva en la
 * lista, pero no debe sumar en los KPIs de cobrado / neto.
 */
import { describe, it, expect } from "vitest";
import {
  FILTROS_LIBRO_PAGOS_INICIALES, desgloseLibroPagos, filtrarPagos, repCancelado,
  totalesLibroPagos,
  type PagoLibro,
} from "@/features/tesoreria/domain/libroPagos";

import { filasLibroPagosExport, libroPagosACsv, resumenOrigen } from "../../services/libroPagosExport";

function pago(over: Partial<PagoLibro> = {}): PagoLibro {
  return {
    id: "p1",
    tipo: "cobro",
    fecha: "2026-09-01",
    contraparte: "Cliente SA",
    contraparte_id: "c1",
    documento_id: "f1",
    documento_folio: "A-1",
    moneda: "MXN",
    monto: 1000,
    tipo_cambio: 1,
    monto_mxn: 1000,
    metodo_pago: "Transferencia",
    referencia: null,
    cuenta_bancaria_id: null,
    cuenta_alias: null,
    cuenta_banco: null,
    notas: null,
    embarque_id: null,
    diferencia_cambiaria_mxn: 0,
    estado_rep: "Timbrado",
    folio_rep: "REP-1",
    es_ajuste: false,
    es_anticipo_aplicado: false,
    lote_id: null,
    conciliado: true,
    movimiento_id: null,
    created_at: null,
    ...over,
  };
}

describe("totalesLibroPagos · REP cancelado (MNY-07)", () => {
  it("excluye el cobro cancelado de cobrado y neto, pero lo cuenta como fila", () => {
    const t = totalesLibroPagos([
      pago(),
      pago({ id: "p2", estado_rep: "Cancelado", monto_mxn: 500 }),
    ]);
    expect(t.cobradoMxn).toBe(1000);
    expect(t.netoMxn).toBe(1000);
    expect(t.conteo).toBe(2);
  });

  it.each(["todas", "5614"])("AG05 separa vigentes, históricos, lote y moneda en %s", cuentaId => {
    const usd = (id: string, monto: number, extra: Partial<PagoLibro> = {}) => pago({
      id, documento_folio: id, moneda: "USD", monto, monto_mxn: null, tipo_cambio: null, cuenta_bancaria_id: "5614", ...extra,
    });
    const filas = [
      ...Array.from({ length: 14 }, (_, i) => usd(i ? "L" + i : "F1029", i ? 10000 : 39499.74, { lote_id: "lote" })),
      ...Array.from({ length: 5 }, (_, i) => usd("I" + i, i ? 10000 : 25259.85)),
      usd("F1036", 5548.40, { folio_rep: "P175" }),
      usd("F1042", 9447.80, { estado_rep: "Pendiente", folio_rep: null }),
      usd("F1036", 5720, { estado_rep: "Cancelado" }),
    ];
    const filtros = { ...FILTROS_LIBRO_PAGOS_INICIALES, cuentaId };
    const visibles = filtrarPagos(filas, filtros);
    expect(visibles[0].documento_folio).toBe("F1029");
    expect(desgloseLibroPagos(visibles)).toMatchObject({ vigentes: 21, historicos: 1, excluidos: 0,
      origen: [{ moneda: "USD", cobrado: 249755.79, lote: 169499.74, aplicaciones: 14, individuales: 80256.05, sueltos: 7 }] });
    expect(totalesLibroPagos(visibles)).toMatchObject({ cobradoMxn: 0, sinTcCount: 21 });
    expect(resumenOrigen(visibles).conteo).toBe("21 vigentes · 1 histórico");
    expect(filtrarPagos(filas, { ...filtros, texto: "P175" })).toHaveLength(1);
    const csv = libroPagosACsv(filasLibroPagosExport(visibles));
    for (const t of ["Histórico · no suma", "P175", "F1042", "Pendiente", "9,447.80"]) expect(csv).toContain(t);
  });

  it("no redondea los equivalentes en MXN antes de sumar el periodo", () => {
    const importes = [10.004, 10.004].map((monto_mxn, i) => pago({ id: String(i), moneda: "USD", monto_mxn }));
    expect(totalesLibroPagos(importes).netoMxn).toBe(20.008);
  });

  it("no aplica a pagos a proveedor ni a estados vigentes", () => {
    expect(repCancelado(pago({ tipo: "pago", estado_rep: "Cancelado" }))).toBe(false);
    expect(repCancelado(pago())).toBe(false);
    expect(repCancelado(pago({ estado_rep: "cancelado" }))).toBe(true);
  });
});
