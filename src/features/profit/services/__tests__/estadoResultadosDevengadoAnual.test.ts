import { beforeEach, describe, expect, it, vi } from "vitest";
import { fechaFiscalFactura } from "@/features/profit/domain/fechaFiscalFactura";
import {
  mapFacturaRows, mapNotaCreditoRows, mapProveedorFacturaRows, mapProveedorNotaCreditoRows,
  type FacturaRow, type NotaCreditoRow, type ProveedorFacturaRow, type ProveedorNotaCreditoRow,
} from "@/lib/mappers/estadoResultadosRows";
import type { EmbarqueER } from "@/features/profit/domain/estadoResultados";

const datos = vi.hoisted(() => ({
  facturas: [] as FacturaRow[], ncs: [] as NotaCreditoRow[],
  pfacts: [] as ProveedorFacturaRow[], pncs: [] as ProveedorNotaCreditoRow[],
  embarques: [] as Array<EmbarqueER & { expediente: string }>,
}));
const fetches = vi.hoisted(() => ({
  facturas: vi.fn(), ncs: vi.fn(), pfacts: vi.fn(), pncs: vi.fn(),
}));
type FilaDof = {
  fecha: string; usd_mxn: number; eur_mxn: number | null;
  fecha_publicacion_usd?: string | null; origen?: string;
};
const dof = vi.hoisted(() => ({ filas: [] as FilaDof[] }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => {
  let filas = dof.filas.slice();
  const consulta = {
    select: () => consulta,
    gt: (campo: "usd_mxn" | "eur_mxn", valor: number) => {
      filas = filas.filter((f) => Number(f[campo]) > valor);
      return consulta;
    },
    gte: (_: string, fecha: string) => { filas = filas.filter((f) => f.fecha >= fecha); return consulta; },
    lte: (_: string, fecha: string) => { filas = filas.filter((f) => f.fecha <= fecha); return consulta; },
    lt: (_: string, fecha: string) => { filas = filas.filter((f) => f.fecha < fecha); return consulta; },
    order: () => { filas.sort((a, b) => b.fecha.localeCompare(a.fecha)); return consulta; },
    limit: (cantidad: number) => { filas = filas.slice(0, cantidad); return consulta; },
    then: (resolve: (r: { data: FilaDof[]; error: null }) => unknown) => resolve({ data: filas, error: null }),
  };
  return consulta;
} } }));
vi.mock("../estadoResultadosFetch", () => ({
  fetchFacturasMes: fetches.facturas,
  fetchNotasCreditoMes: fetches.ncs,
  fetchProveedorFacturasMes: fetches.pfacts,
  fetchProveedorNotasCreditoMes: fetches.pncs,
  loadEmbarquesPorIds: async (ids: string[]) => datos.embarques.filter((e) => ids.includes(e.id)),
  loadEmbarquesPorExpedientes: async (exps: string[]) => new Map(
    datos.embarques.filter((e) => exps.includes(e.expediente)).map((e) => [e.expediente, e]),
  ),
  loadEmbarqueIdsPorFacturaProveedor: async (ids: string[]) => new Map(
    datos.pfacts.filter((pf) => ids.includes(pf.id) && pf.embarque_id)
      .map((pf) => [pf.id, pf.embarque_id!]),
  ),
}));
import { fetchEstadoResultadosDevengado, fetchEstadoResultadosDevengadoAnual } from "../estadoResultadosDevengado";

const enRango = (fecha: string, desde: string, hasta: string) => fecha >= desde && fecha <= hasta;
const params = { organizationId: "org-83", year: 2026 };

beforeEach(() => {
  vi.clearAllMocks();
  dof.filas = [];
  datos.facturas = []; datos.ncs = []; datos.pfacts = []; datos.pncs = []; datos.embarques = [];
  fetches.facturas.mockImplementation(async (_org, desde, hasta) => datos.facturas.filter((f) => enRango(fechaFiscalFactura(f), desde, hasta)));
  fetches.ncs.mockImplementation(async (_org, desde, hasta) => datos.ncs.filter((nc) => enRango(nc.fecha_emision, desde, hasta)));
  fetches.pfacts.mockImplementation(async (_org, desde, hasta) => datos.pfacts.filter((pf) => enRango(pf.fecha_emision, desde, hasta)));
  fetches.pncs.mockImplementation(async (_org, desde, hasta) => datos.pncs.filter((nc) => enRango(nc.fecha, desde, hasta)));
});

describe("AUD83: tendencia de Facturas y EERR mensual con el mismo criterio contable", () => {
  it("octubre conserva ingresos 251.11 y utilidad −2883.29, sin IVA ni NC brutas", async () => {
    datos.facturas = mapFacturaRows([{
      id: "a3", subtotal: 301.11, total: 349.29, moneda: "MXN", fecha_emision: "2026-10-03",
    }]);
    datos.ncs = mapNotaCreditoRows([{
      id: "nc1", folio: "NC1", factura_id: "a3", monto: 58, moneda: "MXN", fecha_emision: "2026-10-03",
      conceptos: [{ cantidad: 1, precio_unitario: 50, tipo_iva: "gravado_16", iva: 8 }],
    }]);
    datos.pfacts = mapProveedorFacturaRows([{
      id: "pf1", subtotal: 3134.40, total: 3635.90, moneda: "MXN", fecha_emision: "2026-10-04",
    }]);
    const anual = await fetchEstadoResultadosDevengadoAnual(params);
    expect(fetches.facturas).toHaveBeenCalledTimes(1);
    expect(fetches.pfacts).toHaveBeenCalledTimes(1);
    expect(fetches.ncs).toHaveBeenCalledTimes(1);
    expect(fetches.pncs).toHaveBeenCalledTimes(1);
    expect(fetches.ncs).toHaveBeenCalledWith("org-83", "2026-01-01", "2026-12-31");
    const mensual = await fetchEstadoResultadosDevengado({ ...params, month: 10 });
    const octubre = anual.find((fila) => fila.mes === 10)!;
    expect(octubre).toEqual({ valuacion: { completa: true, conceptos_sin_tc_count: 0, excluidos_sin_tc: [] }, mes: 10, ingresos_mxn: 251.11, costos_mxn: 3134.4 });
    expect(octubre.ingresos_mxn).toBe(mensual.totalIngresos.total);
    expect(octubre.costos_mxn).toBe(mensual.totalCostos.total);
    expect(octubre.ingresos_mxn - octubre.costos_mxn).toBeCloseTo(-2883.29, 2);
    expect(anual).toHaveLength(12);
    expect(anual.filter((fila) => fila.mes !== 10).every((fila) => fila.ingresos_mxn === 0 && fila.costos_mxn === 0)).toBe(true);
  });

  it("respeta el TC documental de factura, NC cliente, factura proveedor y NC proveedor", async () => {
    datos.embarques = [{ id: "emb1", expediente: "EXP1", modo: "Aéreo", tipo_cambio_usd: 15, tipo_cambio_eur: 23 }];
    datos.facturas = mapFacturaRows([{
      id: "usd", expediente: "EXP1", subtotal: 100, total: 116, moneda: "USD", tipo_cambio: 19, fecha_emision: "2026-10-02",
    }, {
      id: "eur", expediente: "EXP1", subtotal: 100, total: 116, moneda: "EUR", fecha_emision: "2026-10-02",
    }]);
    datos.ncs = mapNotaCreditoRows([{
      id: "nc-usd", factura_id: "usd", monto: 58, conceptos: [{ cantidad: 1, precio_unitario: 50 }],
      moneda: "USD", tipo_cambio: 21, fecha_emision: "2026-10-03",
    }]);
    datos.pfacts = mapProveedorFacturaRows([{
      id: "pf-usd", embarque_id: "emb1", subtotal: 100, total: 116, moneda: "USD", tipo_cambio_usd: 20, fecha_emision: "2026-10-02",
    }]);
    datos.pncs = mapProveedorNotaCreditoRows([{
      id: "pnc-usd", proveedor_factura_id: "pf-usd", monto: 50, subtotal: 50, moneda: "USD", tipo_cambio: 22, fecha: "2026-10-03",
    }]);
    const [octubre] = await fetchEstadoResultadosDevengadoAnual({ ...params, desdeMes: 10, hastaMes: 10 });
    const mensual = await fetchEstadoResultadosDevengado({ ...params, month: 10 });
    expect(octubre).toEqual({ valuacion: { completa: true, conceptos_sin_tc_count: 0, excluidos_sin_tc: [] }, mes: 10, ingresos_mxn: 3150, costos_mxn: 900 });
    expect(octubre.ingresos_mxn).toBe(mensual.totalIngresos.total);
    expect(octubre.costos_mxn).toBe(mensual.totalCostos.total);
  });

  it("reconoce por fecha fiscal MX y fecha de negocio de NC, sin moverlas por updated_at", async () => {
    datos.facturas = mapFacturaRows([{
      id: "septiembre", subtotal: 100, moneda: "MXN", fecha_emision: "2026-09-30", timbrado_en: "2026-10-01T05:59:59Z",
    }, {
      id: "octubre", subtotal: 200, moneda: "MXN", fecha_emision: "2026-09-25", timbrado_en: "2026-10-01T06:00:00Z",
    }]);
    datos.ncs = mapNotaCreditoRows([{
      id: "nc1", factura_id: "septiembre", monto: 58, moneda: "MXN", fecha_emision: "2026-09-30", updated_at: "2026-11-04",
      conceptos: [{ cantidad: 1, precio_unitario: 50 }],
    }]);
    const anual = await fetchEstadoResultadosDevengadoAnual(params);
    for (const month of [9, 10]) {
      const mensual = await fetchEstadoResultadosDevengado({ ...params, month });
      expect(anual[month - 1].ingresos_mxn).toBe(mensual.totalIngresos.total);
    }
    expect(anual[8].ingresos_mxn).toBe(50);
    expect(anual[9].ingresos_mxn).toBe(200);
    expect(anual[10].ingresos_mxn).toBe(0);
  });

  it("EUR factura y NC usan su TC documental y coinciden mensual/anual aunque el DOF y embarque difieran", async () => {
    datos.embarques = [{ id: "emb-eur", expediente: "EXP-EUR", modo: "Aéreo", tipo_cambio_usd: 18, tipo_cambio_eur: 23 }];
    datos.facturas = mapFacturaRows([
      { id: "eur-sin-emb", subtotal: 100, moneda: "EUR", tipo_cambio: 20, fecha_emision: "2026-10-02" },
      { id: "eur-con-emb", expediente: "EXP-EUR", subtotal: 100, moneda: "EUR", tipo_cambio: 20, fecha_emision: "2026-10-02" },
    ]);
    datos.ncs = mapNotaCreditoRows([{
      id: "nc-eur", factura_id: "eur-sin-emb", monto: 58, conceptos: [{ cantidad: 1, precio_unitario: 50 }],
      moneda: "EUR", tipo_cambio: 19, fecha_emision: "2026-10-03",
    }]);
    datos.pfacts = mapProveedorFacturaRows([{
      id: "pf-eur", embarque_id: "emb-eur", subtotal: 100, moneda: "EUR", tipo_cambio_usd: 18, fecha_emision: "2026-10-02",
    }]);
    datos.pncs = mapProveedorNotaCreditoRows([{
      id: "pnc-eur", proveedor_factura_id: "pf-eur", monto: 50, subtotal: 50, moneda: "EUR", tipo_cambio: 22, fecha: "2026-10-03",
    }]);
    const mensual = await fetchEstadoResultadosDevengado({ ...params, month: 10 });
    const [anual] = await fetchEstadoResultadosDevengadoAnual({ ...params, desdeMes: 10, hastaMes: 10 });
    expect(mensual.totalIngresos.total).toBe(3050);
    expect(mensual.totalCostos.total).toBe(700);
    expect(anual).toEqual({ valuacion: { completa: true, conceptos_sin_tc_count: 0, excluidos_sin_tc: [] }, mes: 10, ingresos_mxn: 3050, costos_mxn: 700 });
  });

  it("una NC sin base avisa en su mes sin bloquear los demás meses", async () => {
    datos.pfacts = mapProveedorFacturaRows([{ id: "f", subtotal: 100, moneda: "MXN", fecha_emision: "2026-10-02" }]);
    datos.pncs = mapProveedorNotaCreditoRows([{ id: "legacy", proveedor_factura_id: "f", monto: 58, moneda: "MXN", fecha: "2026-10-03" }]);
    const mensual = await fetchEstadoResultadosDevengado({ ...params, month: 10 });
    const anual = await fetchEstadoResultadosDevengadoAnual(params);
    expect(mensual.totalCostos.total).toBe(100);
    expect(mensual.notas_proveedor_sin_base).toEqual(["legacy"]);
    expect(anual[9]).toMatchObject({ costos_mxn: 100, notas_proveedor_sin_base_count: 1 });
    expect(anual[8]).toEqual({ valuacion: { completa: true, conceptos_sin_tc_count: 0, excluidos_sin_tc: [] }, mes: 9, ingresos_mxn: 0, costos_mxn: 0 });
  });

  it("un rango entre años carga sólo los meses solicitados y conserva bloqueo de NC sin desglose", async () => {
    datos.facturas = mapFacturaRows([{ id: "a3", subtotal: 100, moneda: "MXN", fecha_emision: "2026-10-03" }]);
    datos.ncs = mapNotaCreditoRows([
      { id: "fuera", factura_id: "a3", folio: "NC fuera", monto: 58, moneda: "MXN", fecha_emision: "2026-11-03", conceptos: [] },
      { id: "dentro", factura_id: "a3", folio: "NC dentro", monto: 58, moneda: "MXN", fecha_emision: "2026-10-03", conceptos: [] },
    ]);
    await expect(fetchEstadoResultadosDevengadoAnual({ ...params, desdeMes: 10, hastaMes: 10 })).rejects.toMatchObject({
      notas: [{ id: "dentro", folio: "NC dentro" }],
    });
    expect(fetches.ncs).toHaveBeenCalledWith("org-83", "2026-10-01", "2026-10-31");
  });
});


it("EX01: monthly and annual accrued results retain the same unavailable FX valuation", async () => {
  datos.pfacts = mapProveedorFacturaRows([{
    id: "pf-ex01", subtotal: 100, total: 116, moneda: "CAD", fecha_emision: "2026-10-04",
  }]);
  const mensual = await fetchEstadoResultadosDevengado({ ...params, month: 10 });
  const anual = await fetchEstadoResultadosDevengadoAnual(params);
  expect(mensual.valuacion).toMatchObject({ completa: false, conceptos_sin_tc_count: 1,
    excluidos_sin_tc: [{embarque_id: "pf-pf-ex01", moneda: "CAD", nominal: 100, seccion: "costos"}],
  });
  expect(anual[9].valuacion).toEqual(mensual.valuacion);
  expect(anual[8].valuacion?.completa).toBe(true);
});

it("XREP-H01 conserva el DOF de la fecha fiscal en el mensual y el anual", async () => {
  datos.pfacts = mapProveedorFacturaRows([{ id: "proveedor-oct", moneda: "USD", subtotal: 100, fecha_emision: "2026-10-10" }]);
  dof.filas = [
    { fecha: "2026-11-12", usd_mxn: 20, eur_mxn: 23 },
    { fecha: "2026-10-09", usd_mxn: 18, eur_mxn: 21 },
  ];
  const octubre = () => fetchEstadoResultadosDevengado({ ...params, month: 10 });
  expect((await octubre()).totalCostos.total).toBe(1800);
  dof.filas[0].usd_mxn = 24;
  const mensual = await octubre();
  expect(mensual.totalCostos.total).toBe(1800);
  expect(mensual.valuacion?.referencias_dof).toEqual([
    { moneda: "USD", fecha_registro: "2026-10-09", fecha_publicacion: null },
  ]);
  const anual = await fetchEstadoResultadosDevengadoAnual(params);
  expect(anual.find(f => f.mes === 10)?.costos_mxn).toBe(1800);
  dof.filas = dof.filas.slice(0, 1);
  expect((await octubre()).valuacion?.completa).toBe(false);
});

it("XREP-H01 valúa cada moneda y ambas NC con la vigencia fiscal sin confundir publicación con registro", async () => {
  dof.filas = [
    { fecha: "2026-10-02", usd_mxn: 18, eur_mxn: 22, fecha_publicacion_usd: "2026-10-01" },
    { fecha: "2026-10-05", usd_mxn: 19, eur_mxn: null, fecha_publicacion_usd: "2026-10-02" },
    { fecha: "2026-10-07", usd_mxn: 20, eur_mxn: 24, fecha_publicacion_usd: "2026-10-06" },
  ];
  datos.embarques = [{ id: "e", expediente: "E", modo: "Aéreo", tipo_cambio_usd: 27, tipo_cambio_eur: 29 }];
  datos.facturas = mapFacturaRows([
    { id: "f", subtotal: 100, moneda: "USD", fecha_emision: "2026-10-02", timbrado_en: "2026-10-06T04:00:00Z" },
    { id: "f2", subtotal: 200, moneda: "MXN", fecha_emision: "2026-10-06" },
    { id: "f3", subtotal: 10, moneda: "EUR", fecha_emision: "2026-10-02", expediente: "E" },
  ]);
  datos.ncs = mapNotaCreditoRows([{
    id: "nc", factura_id: "f", monto: 20, conceptos: [{ cantidad: 1, precio_unitario: 20 }], moneda: "EUR", fecha_emision: "2026-10-07",
  }]);
  datos.pfacts = mapProveedorFacturaRows([{ id: "pf", moneda: "USD", subtotal: 80, tipo_cambio_usd: 30, fecha_emision: "2026-10-02" }]);
  datos.pncs = mapProveedorNotaCreditoRows([{
    id: "pnc", proveedor_factura_id: "pf", monto: 10, subtotal: 10, moneda: "EUR", fecha: "2026-10-06",
  }]);
  const mes = await fetchEstadoResultadosDevengado({ ...params, month: 10 });
  expect(mes.totalIngresos.total).toBe(100 * 19 + 200 + 10 * 29 - 20 * 24);
  expect(mes.totalCostos.total).toBe(80 * 30 - 10 * 22);
  expect(mes.valuacion?.referencias_dof).toEqual([
    { moneda: "EUR", fecha_registro: "2026-10-02", fecha_publicacion: null },
    { moneda: "USD", fecha_registro: "2026-10-05", fecha_publicacion: "2026-10-02" },
    { moneda: "EUR", fecha_registro: "2026-10-07", fecha_publicacion: null },
  ]);
  const anual = await fetchEstadoResultadosDevengadoAnual(params);
  expect(anual[9]).toMatchObject({ ingresos_mxn: mes.totalIngresos.total, costos_mxn: mes.totalCostos.total, valuacion: mes.valuacion });
});

it("XREP-H01 conserva el EUR positivo del año anterior cuando la última fila sólo contiene USD", async () => {
  dof.filas = [
    { fecha: "2025-12-29", usd_mxn: 17, eur_mxn: 20 },
    { fecha: "2025-12-31", usd_mxn: 18, eur_mxn: null, origen: "manual", fecha_publicacion_usd: "2025-12-30" },
    { fecha: "2026-01-02", usd_mxn: 19, eur_mxn: 23 },
  ];
  datos.pfacts = mapProveedorFacturaRows([{ id: "pf", moneda: "USD", subtotal: 100, fecha_emision: "2026-01-01" }]);
  datos.pncs = mapProveedorNotaCreditoRows([{
    id: "pnc", proveedor_factura_id: "pf", monto: 10, subtotal: 10, moneda: "EUR", fecha: "2026-01-01",
  }]);
  const enero = await fetchEstadoResultadosDevengado({ ...params, month: 1 });
  expect(enero.totalCostos.total).toBe(100 * 18 - 10 * 20);
  expect(enero.valuacion?.referencias_dof).toEqual([
    { moneda: "EUR", fecha_registro: "2025-12-29", fecha_publicacion: null },
    { moneda: "USD", fecha_registro: "2025-12-31", fecha_publicacion: null },
  ]);
  const anual = await fetchEstadoResultadosDevengadoAnual(params);
  expect(anual[0]).toMatchObject({ costos_mxn: enero.totalCostos.total, valuacion: enero.valuacion });
  dof.filas.shift();
  const sinEur = await fetchEstadoResultadosDevengado({ ...params, month: 1 });
  expect(sinEur.valuacion).toMatchObject({ completa: false, conceptos_sin_tc_count: 1, excluidos_sin_tc: [{ moneda: "EUR", nominal: -10 }] });
});
