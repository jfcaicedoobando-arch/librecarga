import assert from "node:assert/strict";
import { fixture } from "../local-fixtures.mjs";
import { control } from "./control.mjs";

export const { company: A, otherCompany: B, org, rfc } = fixture;
export const uid = (n) => "00006000-0000-4000-9000-" + String(n).padStart(12, "0");
export const quote = (v) => (v == null ? "NULL" : "'" + String(v).replaceAll("'", "''") + "'");
export const json = (v) => quote(JSON.stringify(v)) + "::jsonb";
export const money = (n) => (n / 100).toFixed(2);
// Una fecha civil no tiene hora. Si ya viene un instante, conserva su zona y precisión.
const createdAt = (date) => quote(/^\d{4}-\d{2}-\d{2}$/.test(date) ? date + "T12:00:00Z" : date);
const accounts = {
  cash: ["102.01", "Banco principal", "ACTIVO"],
  customers: ["105.01", "Clientes laboratorio", "ACTIVO"],
  vat: ["118.01", "IVA acreditable", "ACTIVO"],
  suspense: ["107.01", "Temporal por aclarar", "ACTIVO"],
  pending: ["209.01", "IVA pendiente", "PASIVO"],
  collected: ["208.01", "IVA trasladado", "PASIVO"],
  capital: ["301.01", "Capital inicial", "CAPITAL"],
  sales: ["401.01", "Ingresos por servicio", "INGRESOS"],
  freight: ["601.72", "Fletes de prueba", "GASTOS"],
  fees: ["701.10", "Comisiones de prueba", "GASTOS"],
};
const sales = [
  ["customers", 1160000],
  ["sales", -1000000],
  ["pending", -160000],
];
const paid = [
  ["cash", 464000],
  ["customers", -464000],
  ["pending", 64000],
  ["collected", -64000],
];
const freight = [
  ["freight", 300000],
  ["vat", 48000],
  ["cash", -348000],
];
const fee = [
  ["fees", 10000],
  ["vat", 1600],
  ["cash", -11600],
];
const pending = [
  ["suspense", 25000],
  ["cash", -25000],
];
export function reference(key) {
  return control(key, [sales, paid, freight, fee, pending, ...(key === "M1" ? [freight] : [])]);
}
export function account(id, code, name, type, opts = {}) {
  const {
    company = A,
    nature = ["ACTIVO", "GASTOS", "COSTOS"].includes(type) ? "DEUDORA" : "ACREEDORA",
    parent = null,
    currency = "MXN",
    group = false,
    sat = code,
  } = opts;
  return `INSERT INTO accounts(id,company_id,code,name,type,nature,level,is_affectable,sat_group_code,initial_balance,currency,parent_code)
    VALUES('${id}','${company}','${code}',${quote(name)},'${type}','${nature}',${parent ? 2 : 1},${!group},'${sat}',0,'${currency}',${quote(parent)});`;
}
export function journal(id, folio, date, concept, lines, options = {}) {
  const {
    company = A,
    type = "DIARIO",
    origin = "MANUAL",
    status = "APROBADA",
    ref = id,
    uuid = null,
    period = Number(date.slice(5, 7)),
  } = options;
  assert.equal(
    lines.reduce((n, [, v]) => n + v, 0),
    0,
  );
  return `INSERT INTO polizas(id,company_id,tipo,folio,fecha,ejercicio,periodo,concepto,origin,review_status,cfdi_uuid,created_at)
    VALUES('${id}','${company}','${type}',${folio},'${date}',${date.slice(0, 4)},${period},${quote(concept)},'${origin}','${status}',${quote(uuid)},${createdAt(date)});
    ${lines
      .map(
        (
          [key, n, doc],
          i,
        ) => `INSERT INTO poliza_movements(id,poliza_id,account_id,account_code,account_name,cargo,abono,referencia,concepto,cfdi_uuid)
    SELECT '${id}-${i}','${id}',id,code,name,${money(Math.max(n, 0))},${money(Math.max(-n, 0))},${quote(ref)},${quote(concept)},${quote(doc)}
      FROM accounts WHERE id='${key}' AND company_id='${company}';`,
      )
      .join("\n")}`;
}
export function doc(n, journalId, folio, date, total, opts = {}) {
  const {
    company = A,
    type = "I",
    sent = false,
    currency = "MXN",
    rate = 1,
    method = "PUE",
    status = "VIGENTE",
    name = "Proveedor ficticio",
    tax = "BBB010101BBB",
    memo = "Servicio sintético",
    xml = "<Comprobante/>",
    paid = null,
    foreign = false,
  } = opts;
  return `INSERT INTO cfdi_documents(id,company_id,uuid,fecha,fecha_pago,tipo_comprobante,direction,emisor_rfc,emisor_nombre,
      receptor_rfc,receptor_nombre,concepto_principal,moneda,tipo_cambio,total,xml_raw,status_sat,metodo_pago,poliza_id,folio,is_foreign_no_cfdi,created_at)
    VALUES('d-${n}','${company}','${foreign ? "EXT-LC-" + n : uid(n)}','${date}',${quote(paid)},'${type}','${sent ? "EMITIDO" : "RECIBIDO"}',
      '${sent ? rfc : tax}',${quote(sent ? "A" : name)},'${sent ? tax : rfc}',${quote(sent ? name : "A")},${quote(memo)},'${currency}',
      ${quote(rate)},${money(total)},${quote(xml)},${quote(status)},${quote(method)},${quote(journalId)},${quote(folio)},${foreign},${createdAt(date)});`;
}
export function repXml(invoice, total, opts = {}) {
  const { date = "2026-11-08", currency = "MXN", rate = 1, part = 1, substitute = "", nodes = 1 } = opts;
  const payment = `<pago20:Pago FechaPago="${date}T10:00:00" MonedaP="${currency}" TipoCambioP="${rate}" Monto="${money(total)}" FormaDePagoP="03">
    <pago20:DoctoRelacionado IdDocumento="${invoice}" MonedaDR="${currency}" NumParcialidad="${part}" ImpPagado="${money(total)}"/></pago20:Pago>`;
  return `<cfdi:Comprobante xmlns:cfdi="http://www.sat.gob.mx/cfd/4" xmlns:pago20="http://www.sat.gob.mx/Pagos20" TipoDeComprobante="P" Moneda="XXX" Total="0">${substitute ? `<cfdi:CfdiRelacionados TipoRelacion="04"><cfdi:CfdiRelacionado UUID="${substitute}"/></cfdi:CfdiRelacionados>` : ""}<cfdi:Complemento><pago20:Pagos>${payment.repeat(nodes)}</pago20:Pagos></cfdi:Complemento></cfdi:Comprobante>`;
}
export function repeatFreight(second = false) {
  return (
    journal("G3", 3, "2026-11-12", "Flete de noviembre", freight, {
      type: "EGRESO",
      ref: second ? "G3" : "G1",
      uuid: second ? uid(5) : null,
    }) + (second ? doc(5, "G3", "F002", "2026-11-12", 348000) : "")
  );
}
export function base({ feeSupport = true } = {}) {
  return (
    Object.entries(accounts)
      .map(([id, a]) => account(id, ...a))
      .join("\n") +
    journal("O1", 1, "2026-10-01", "Aportación inicial", [
      ["cash", 2000000],
      ["capital", -2000000],
    ]) +
    journal("V1", 1, "2026-11-03", "Venta a crédito", sales, { uuid: uid(1) }) +
    journal("C1", 1, "2026-11-08", "Cobro parcial", paid, { type: "INGRESO", uuid: uid(2) }) +
    journal("G1", 1, "2026-11-12", "Flete de noviembre", freight, { type: "EGRESO", uuid: uid(3) }) +
    journal("G2", 2, "2026-11-19", "Comisión de banco", fee, {
      type: "EGRESO",
      uuid: feeSupport ? uid(4) : null,
    }) +
    journal("T1", 2, "2026-11-25", "Pendiente de clasificación", pending) +
    doc(1, "V1", "V001", "2026-11-03", 1160000, { sent: true, method: "PPD", name: "Cliente ficticio" }) +
    doc(2, "C1", "REP1", "2026-11-08", 0, {
      sent: true,
      method: "",
      type: "P",
      paid: "2026-11-08",
      xml: repXml(uid(1), 464000),
    }) +
    doc(3, "G1", "F001", "2026-11-12", 348000, { memo: "Flete de noviembre" }) +
    doc(4, feeSupport ? "G2" : null, "F005", "2026-11-19", 11600, {
      name: "Banco sintético",
      tax: "CCC010101CCC",
    })
  );
}
