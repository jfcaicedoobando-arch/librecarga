import { expect, it } from "vitest";
import type { Apunte, Linea } from "../evidencia";
import type { PagoLibro } from "../libroPagos";
import { sugerirCobros } from "../sugerenciasCobros";

const fecha = "2026-09-12";
const linea: Linea = {
  fecha, id: "linea", importe: 100, referencia: "0000000031 033 034", concepto: "Abono QA",
  archivo: "estado.pdf", ocurrencia: 1, saldo: null, revision: null, vinculos: [], versionLinea: "l1",
};

function crear(importes: number[]) {
  const apuntes: Apunte[] = importes.map((importe, i) => ({
    fecha, importe, id: "m" + i, referencia: "", concepto: "Abono", aplicado: 0, version: "v1", versionSaldo: "s1",
  }));
  const pagos: PagoLibro[] = apuntes.map((m, i) => ({
    tipo: "cobro", fecha, id: "p" + i, movimiento_id: m.id, cuenta_bancaria_id: "cuenta",
    contraparte: "Cliente QA", contraparte_id: "c1", documento_id: "factura" + i,
    documento_folio: "F" + (31 + i), moneda: "USD", monto: m.importe, tipo_cambio: 18,
    monto_mxn: null, metodo_pago: "03", referencia: null, cuenta_alias: null, cuenta_banco: null,
    notas: null, embarque_id: null, diferencia_cambiaria_mxn: 0, estado_rep: "Timbrado", folio_rep: null,
    es_ajuste: false, es_anticipo_aplicado: false, lote_id: null, conciliado: true, created_at: null,
  }));
  return { apuntes, pagos, buscar: (l = linea) => sugerirCobros(l, apuntes, pagos, "USD", "cuenta") };
}

it("explica los tres folios sin incluir otro abono de la misma fecha ni elegirlo automáticamente", () => {
  const { buscar } = crear([50, 99, 30, 20]);
  expect(buscar()).toMatchObject({
    incompleta: false,
    grupos: [{ cliente: "Cliente QA", folios: ["F31", "F33", "F34"], mencionados: 3, referencia: false,
      montos: { m0: "50", m2: "30", m3: "20" } }],
  });
});

it("conserva las dos facturas por el mismo importe y descarta el otro depósito de mañana", () => {
  const { apuntes, pagos, buscar } = crear([18, 18, 17, 17, 15, 15, 15]);
  apuntes[6].fecha = pagos[6].fecha = "2026-09-13";
  expect(buscar({ ...linea, referencia: "Transferencia" }).grupos).toMatchObject([
    { mencionados: 0, folios: ["F31", "F32", "F33", "F34", "F35", "F36"] },
  ]);
});

it("sugiere la suma de fechas distintas sólo con todos los REP y sin aplicaciones parciales", () => {
  const { apuntes, pagos, buscar } = crear([40, 60]);
  apuntes[1].fecha = pagos[1].fecha = "2026-09-14";
  pagos[1].folio_rep = "P2";
  expect(buscar().grupos).toEqual([]);
  pagos[0].folio_rep = "P1";
  expect(buscar().grupos).toMatchObject([{ fechas: [fecha, "2026-09-14"], montos: { m0: "40", m1: "60" } }]);
  expect(buscar({ ...linea, importe: 99.99 }).grupos).toEqual([]);
  apuntes[0].aplicado = 0.01;
  expect(buscar({ ...linea, importe: 99.99 }).grupos).toEqual([]);
  apuntes[0].aplicado = 0;
  apuntes[1].fecha = pagos[1].fecha = "2026-09-15";
  expect(buscar().grupos).toEqual([]);
});

it("usa centavos disponibles, incluido un saldo de un centavo, y rechaza el sentido opuesto", () => {
  const { apuntes, buscar } = crear([60.01, 80.01]);
  apuntes[0].aplicado = 60;
  const parcial = { ...linea, vinculos: [{ id: "1", importe: 19.98, motivo: "QA", movimiento: "antes" }] };
  expect(buscar(parcial).grupos).toMatchObject([{ montos: { m0: "0.01", m1: "80.01" } }]);
  expect(buscar({ ...parcial, importe: -100 }).grupos).toEqual([]);
  apuntes[0].importe = -60.01;
  expect(buscar(parcial).grupos).toEqual([]);
});

it.each([
  { contraparte_id: "otro" }, { contraparte_id: null }, { moneda: "EUR" }, { cuenta_bancaria_id: "distinta" },
  { monto: 46 }, { estado_rep: "Cancelado" }, { es_ajuste: true }, { fecha: "2026-09-13" },
  { documento_folio: "" }, { movimiento_id: null }, { id: "p1" }, { es_anticipo_aplicado: true },
])("descarta un cobro ajeno o incoherente, %o", fallo => {
  const { buscar, pagos } = crear([45, 55]);
  Object.assign(pagos[0], fallo);
  expect(buscar().grupos).toEqual([]);
});

it("cuenta el apunte del lote una vez y nunca agrega integrantes sueltos o repetidos", () => {
  const { buscar, apuntes, pagos } = crear([45, 55]);
  for (const p of pagos) Object.assign(p, { lote_id: "lote", movimiento_id: "m0", cuenta_bancaria_id: null });
  apuntes[0].importe = 100;
  apuntes[0].referencia = linea.referencia;
  expect(buscar().grupos).toMatchObject([{ montos: { m0: "100" }, referencia: true, folios: ["F31", "F32"] }]);
  pagos[1].movimiento_id = "m1";
  apuntes[0].importe = 45;
  expect(buscar().grupos).toEqual([]);
  pagos[1].lote_id = null;
  pagos[1].cuenta_bancaria_id = "cuenta";
  expect(buscar().grupos).toEqual([]);
});

it("distingue empates y avisa al truncar candidatos o combinaciones", () => {
  expect(crear([50, 50, 50]).buscar().grupos).toHaveLength(3);
  expect(crear(Array(13).fill(1)).buscar()).toEqual({ grupos: [], incompleta: true });
  const muchos = crear(Array(6).fill(50)).buscar();
  expect(muchos.incompleta).toBe(true);
  expect(muchos.grupos).toHaveLength(5);
});

it("exige versiones comprobables y descarta apuntes duplicados", () => {
  const { buscar, apuntes } = crear([45, 55]);
  expect(buscar({ ...linea, versionLinea: undefined }).grupos).toEqual([]);
  apuntes[0].versionSaldo = undefined;
  expect(buscar().grupos).toEqual([]);
  apuntes[0].versionSaldo = "otra";
  apuntes.push({ ...apuntes[0] });
  expect(buscar().grupos).toEqual([]);
});
