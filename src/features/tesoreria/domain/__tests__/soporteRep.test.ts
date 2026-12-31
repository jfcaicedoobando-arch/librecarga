import { expect, it } from "vitest";
import type { Apunte, Linea } from "../evidencia";
import type { PagoLibro } from "../libroPagos";
import { claveSoporteRep, esSoporteRep, MARCA_REP } from "../soporteRep";

const fecha = "2026-09-12";

function ejemplo(importes = [0.1, 0.2]) {
  const linea: Linea = {
    id: "abono", fecha, concepto: "Transferencia", referencia: "123", importe: 0.3, saldo: null,
    archivo: "estado.pdf", ocurrencia: 1, versionLinea: "l1", vinculos: [], revision: null,
  };
  const apuntes: Apunte[] = importes.map((importe, i) => ({
    id: "m" + i, fecha, concepto: "Cobro", referencia: "", importe, aplicado: 0,
    version: "v1", versionSaldo: "s1", tipoRegistro: "cobro", cobros: 1,
  }));
  const pagos: PagoLibro[] = apuntes.map((m, i) => ({
    id: "p" + i, tipo: "cobro", fecha, movimiento_id: m.id, cuenta_bancaria_id: "cuenta",
    contraparte: "Cliente", contraparte_id: "cliente", documento_id: "doc" + i,
    documento_folio: "F" + i, moneda: "USD", monto: m.importe, tipo_cambio: 18, monto_mxn: null,
    metodo_pago: "03", referencia: null, cuenta_alias: null, cuenta_banco: null, notas: null,
    embarque_id: null, diferencia_cambiaria_mxn: 0, estado_rep: "Timbrado", folio_rep: "P" + i,
    es_ajuste: false, es_anticipo_aplicado: false, lote_id: null, conciliado: true, created_at: null,
  }));
  const partidas = apuntes.map(m => ({ movimiento: m.id, importe: m.importe }));
  const clave = () => claveSoporteRep(linea, apuntes, pagos, "USD", "cuenta", partidas);
  return { linea, apuntes, pagos, partidas, clave };
}

function lote() {
  const datos = ejemplo();
  const { apuntes, pagos, partidas } = datos;
  apuntes.pop();
  partidas.pop();
  apuntes[0].importe = partidas[0].importe = 0.3;
  apuntes[0].tipoRegistro = "lote_cobro";
  apuntes[0].cobros = 2;
  for (const p of pagos) {
    p.cuenta_bancaria_id = null;
    p.lote_id = "lote";
    p.movimiento_id = "m0";
  }
  return datos;
}

it("sólo reconoce la marca exacta al inicio del motivo", () => {
  expect(esSoporteRep(MARCA_REP + "Cotejo")).toBe(true);
  expect(esSoporteRep("Texto " + MARCA_REP)).toBe(false);
  expect(esSoporteRep(MARCA_REP.trim())).toBe(false);
});

it("cuadra por centavos y conserva una clave canónica para la relectura", () => {
  const { clave, apuntes, partidas, pagos } = ejemplo();
  const antes = clave();
  expect(antes).toBeDefined();
  expect(JSON.parse(antes ?? "{}").pagos).toEqual([{ id: "p0", rep: "P0", fecha }, { id: "p1", rep: "P1", fecha }]);
  apuntes.reverse();
  partidas.reverse();
  pagos.reverse();
  expect(clave()).toBe(antes);
  pagos[0].folio_rep = "P90";
  expect(clave()).not.toBe(antes);
  pagos[0].folio_rep = "P1";
  apuntes[0].versionSaldo = "otra";
  expect(clave()).not.toBe(antes);
});

it.each(["2026-09-10", "2026-09-11", "2026-09-13", "2026-09-14"])("admite una fecha original próxima al depósito (%s)", dia => {
  const { apuntes, pagos, linea, clave } = ejemplo();
  const original = clave();
  apuntes[0].fecha = pagos[0].fecha = dia;
  expect(clave()).toBeDefined();
  expect(clave()).not.toBe(original);
  expect(pagos[0].fecha).toBe(dia);
  expect(apuntes[0].fecha).toBe(dia);
  expect(linea.fecha).toBe(fecha);
  linea.importe = 0.31;
  expect(clave()).toBeUndefined();
});

it.each(["2026-09-09", "2026-09-15", "2026-09-12T00:00:00", ""])("rechaza toda la remesa por una fecha inválida o fuera de rango (%s)", dia => {
  const { pagos, apuntes, clave } = ejemplo();
  apuntes[1].fecha = pagos[1].fecha = dia;
  expect(clave()).toBeUndefined();
});

it("compara cada pago con el día del abono incluso entre años y valida el calendario", () => {
  const { linea, pagos, apuntes, clave } = ejemplo();
  linea.fecha = "2027-01-01";
  apuntes[0].fecha = pagos[0].fecha = "2026-12-30";
  apuntes[1].fecha = pagos[1].fecha = "2027-01-03";
  expect(clave()).toBeDefined();
  linea.fecha = "2026-03-01";
  apuntes[0].fecha = pagos[0].fecha = "2026-02-29";
  apuntes[1].fecha = pagos[1].fecha = "2026-03-02";
  expect(clave()).toBeUndefined();
});

it("valida selecciones manuales fuera del límite de sugerencias e ignora otros movimientos", () => {
  const { linea, partidas, clave } = ejemplo(Array(16).fill(0.01));
  linea.importe = 0.15;
  partidas.shift();
  expect(clave()).toBeDefined();
});

it("rechaza faltantes, excesos, aplicaciones parciales y pagos únicos", () => {
  const { linea, clave, partidas } = ejemplo();
  for (const importe of [0.29, 0.31, -0.3, 0.301, 0]) {
    linea.importe = importe;
    expect(clave()).toBeUndefined();
  }
  linea.importe = 0.3;
  partidas[0].importe = 0.09;
  partidas[1].importe = 0.21;
  expect(clave()).toBeUndefined();
  expect(ejemplo([0.3]).clave()).toBeUndefined();
});

it("descarta aplicaciones previas y selecciones ambiguas", () => {
  const { linea, apuntes, partidas, clave } = ejemplo();
  linea.vinculos.push({ id: "anterior", movimiento: "m2", importe: 0.01, motivo: "Previo" });
  expect(clave()).toBeUndefined();
  linea.vinculos = [];
  partidas.push({ ...partidas[0] });
  expect(clave()).toBeUndefined();
  partidas.pop();
  apuntes.push({ ...apuntes[0] });
  expect(clave()).toBeUndefined();
});

it.each([
  { estado_rep: "Cancelado" }, { estado_rep: "Pendiente" }, { folio_rep: " " }, { folio_rep: null },
  { tipo: "anticipo" }, { es_ajuste: true }, { es_anticipo_aplicado: true }, { id: "p1" }, { id: "" },
  { fecha: "2026-09-11" }, { moneda: "MXN" }, { cuenta_bancaria_id: "otra" }, { contraparte_id: "otro" },
  { documento_id: null }, { documento_folio: "" }, { monto: 0.11 }, { monto: 0.101 },
])("descarta el pago ajeno, duplicado o sin soporte %o", cambio => {
  const { pagos, clave } = ejemplo();
  Object.assign(pagos[0], cambio);
  expect(clave()).toBeUndefined();
});

it.each([
  { elegible: false }, { estadoConciliacion: "Ignorado" }, { aplicado: 0.01 }, { disponible: 0.09 },
  { versionSaldo: undefined }, { version: "" }, { tipoRegistro: "otro" }, { cobros: 0 }, { fecha: "2026-09-11" },
])("rechaza un apunte parcial, inactivo o incoherente %o", cambio => {
  const { apuntes, clave } = ejemplo();
  Object.assign(apuntes[0], cambio);
  expect(clave()).toBeUndefined();
});

it("cuenta un lote íntegro una vez y comprueba la cantidad e importe de sus cobros", () => {
  const { pagos, apuntes, clave } = lote();
  const antes = clave();
  expect(antes).toBeDefined();
  pagos.reverse();
  expect(clave()).toBe(antes);
  pagos[0].monto = 0.19;
  expect(clave()).toBeUndefined();
  pagos[1].monto = 0.11;
  expect(clave()).toBeDefined();
  expect(clave()).not.toBe(antes);
  apuntes[0].cobros = 3;
  expect(clave()).toBeUndefined();
});

it("rechaza lotes repartidos entre apuntes o sin detalle completo", () => {
  const { pagos, clave } = lote();
  pagos.push({ ...pagos[0], id: "p2", movimiento_id: "otro" });
  expect(clave()).toBeUndefined();
  pagos[2].movimiento_id = null;
  expect(clave()).toBeUndefined();
  pagos.pop();
  pagos.pop();
  pagos[0].monto = 0.3;
  expect(clave()).toBeUndefined();
});
