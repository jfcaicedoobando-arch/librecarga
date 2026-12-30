import { createHash } from "node:crypto";
import { A, rfc, uid, journal, doc, account, repXml, money, json, quote } from "./fixtures.mjs";
import { M0 } from "./scenario.mjs";
import { bankCatalog, source, statementSql, groupMatch } from "./banks.mjs";
export const nov = "2026-11-08";
export function signed(n, invoice, total, opts = {}) {
  return repXml(invoice, total, opts).replace(
    "<cfdi:Complemento>",
    `<cfdi:Emisor Rfc="${rfc}"/><cfdi:Receptor Rfc="BBB010101BBB"/><cfdi:Complemento><TimbreFiscalDigital UUID="${uid(n)}"/>`,
  );
}
export function event(n, source, version, status, values = {}, kind = "sale", posted = null) {
  const data = { date: "2026-11-03", uuid: uid(1), ...values };
  const digest = createHash("sha256").update(JSON.stringify(data)).digest("hex");
  return `INSERT INTO lc_proposals(id,company_id,kind,source,version,digest,data,status,poliza_id,created_at,updated_at)
    VALUES('${uid(n)}','${A}','${kind}','${source}',${version},'${digest}',${json(data)},'${status}',${quote(posted)},'2026-11-20','2026-11-20');`;
}
export function received(n = 410) {
  return (
    event(n, "venta-aceptada", 1, "rejected") +
    event(n + 1, "venta-aceptada", 2, "approved", {}, "sale", "V1") +
    event(n + 2, "venta-rechazada", 1, "rejected", { uuid: uid(450), date: "2026-11-15" })
  );
}
export function monthly(actual, expected, options = {}) {
  const income = money(actual);
  const snapshot = json({ banks: 0, cxc: Number(income), cxp: 0, revenue: Number(money(expected)), costs: 0 });
  const date = options.date ?? "2026-11-30";
  return `INSERT INTO lc_monthly_snapshots(company_id,period,connection_key,generated_at,received_at,expected,sources,covered,unacknowledged,incomplete)
    SELECT company_id,'${date}',lc_monthly_key(l),date_trunc('day',statement_timestamp())-interval '${options.stale ? 2 : 0} days',
    date_trunc('day',statement_timestamp()),${snapshot},1,1,0,0 FROM lc_links l WHERE company_id='${A}';`;
}
export function cutBooks(total = 1000000) {
  return (
    account("cash", "102.01", "Banco", "ACTIVO") +
    account("customers", "105.01", "Clientes", "ACTIVO") +
    account("payable", "201.01", "Proveedores", "PASIVO") +
    account("sales", "401.01", "Ventas", "INGRESOS") +
    account("cost", "501.01", "Costos", "COSTOS") +
    journal("V1", 1, "2026-11-03", "Venta del mes", [
      ["customers", total],
      ["sales", -total],
    ])
  );
}
export function invoice(total, paid, credit, delta = 0, n = 510) {
  const sale = "sale-" + n,
    payment = "pay-" + n,
    note = "note-" + n;
  return (
    journal(
      sale,
      n,
      "2026-11-04",
      "Crédito",
      [
        ["customers", total],
        ["sales", -total],
      ],
      { uuid: uid(n) },
    ) +
    journal(
      payment,
      n + 1,
      nov,
      "Cobro",
      [
        ["cash", paid - delta],
        ["customers", delta - paid],
      ],
      { uuid: uid(n + 1) },
    ) +
    journal(
      note,
      n + 2,
      "2026-11-12",
      "Bonificación",
      [
        ["sales", credit],
        ["customers", -credit],
      ],
      { uuid: uid(n + 2) },
    ) +
    doc(n, sale, "V" + n, "2026-11-04", total, { sent: true, method: "PPD" }) +
    doc(n + 1, payment, "P" + n, nov, 0, {
      type: "P",
      sent: true,
      paid: nov,
      xml: signed(n + 1, uid(n), paid),
    }) +
    doc(n + 2, note, "E" + n, "2026-11-12", credit, { type: "E", sent: true }) +
    `UPDATE cfdi_documents SET uuid_relacionado='${uid(n)}' WHERE id='d-${n + 2}';`
  );
}
export function foreign(n, jid, date, total) {
  return doc(n, jid, "EXT" + n, date, total, {
    currency: "USD",
    rate: 17.5,
    tax: "XEXX010101000",
    memo: "Invoice exterior",
    foreign: true,
  });
}
export function paidTwice(duplicate, n = 530, amount = 464000) {
  const id = "second-" + n;
  const entries = [
    ["cash", amount],
    ["customers", -amount],
  ];
  return (
    (duplicate ? journal("prior-" + n, n, nov, "Primera aplicación", entries, { uuid: uid(n) }) : "") +
    journal(id, n + 1, nov, "Sustitución", entries, { uuid: uid(n + 1) }) +
    doc(n, duplicate ? "prior-" + n : null, "RP" + n, nov, 0, {
      sent: true,
      paid: nov,
      type: "P",
      status: "CANCELADO",
      xml: signed(n, uid(n + 2), amount),
    }) +
    doc(n + 1, id, "RS" + n, "2026-11-10", 0, {
      sent: true,
      paid: nov,
      type: "P",
      xml: signed(n + 1, uid(n + 2), amount, { substitute: uid(n) }),
    })
  );
}
export function exchange(n, amount = 10000, rate = 17.3, unit = "USD", nodes = 1) {
  return (
    doc(n, null, "FX" + n, nov, 0, {
      sent: true,
      paid: nov,
      type: "P",
      xml: signed(n, uid(1), amount, { currency: "USD", rate: "17.25000000", nodes }),
    }) +
    event(
      n + 1,
      "pago-" + n,
      1,
      "pending",
      { uuid: uid(n), date: nov, paymentOn: nov, amount: amount / 100, currency: unit, rate },
      "rep",
    )
  );
}
export function posting(n, cents) {
  return (
    journal("part" + n, n, nov, "Aplicación parcial", [
      ["cash", cents],
      ["customers", -cents],
    ]) + groupMatch(source(1, 11, 0), "part" + n + "-0", "part" + n, money(cents))
  );
}
export function deposit(amount, parts) {
  return (
    M0(false) +
    bankCatalog([[1, "cash"]]) +
    statementSql(1, 11, [[8, amount / 100, "ABONO"]]) +
    parts.map((v, i) => posting(720 + i, v)).join("")
  );
}
export function fiscalDocs(
  book = 100000,
  declared = 95000,
  paid = 90000,
  includeAck = true,
  company = A,
  n = 810,
) {
  const line = "ret-" + n;
  const other = "clearing-" + n;
  const pieces = [
    ["support", book],
    ["declaration", declared],
    ["ack", null],
    ["receipt", paid],
  ];
  const sql =
    account(line, "216-01-002", "Retención IVA", "PASIVO", { company }) +
    account(other, "113.05", "IVA por comprobar", "ACTIVO", { company }) +
    journal(
      "tax-" + n,
      n,
      nov,
      "Retención nacional",
      [
        [other, book],
        [line, -book],
      ],
      { company },
    );
  return (
    sql +
    pieces
      .map(([kind, value], i) => {
        if (kind === "ack" && !includeAck) return "";
        const id = uid(n + i),
          pdf = "%PDF-1.4\nPrueba sintética " + id + "\n%%EOF";
        const hash = createHash("sha256").update(pdf).digest("hex");
        const payload = {
          id,
          rfc,
          hash,
          kind,
          folio: "OPERACION" + n,
          filedOn: "2026-12-15",
          paidOn: kind === "receipt" ? "2026-12-16" : null,
          concepts: value === null ? [] : [{ code: "IVA-RET", cents: value, favor: 0 }],
        };
        return `INSERT INTO fiscal_evidence(id,company_id,month,payload,digest,pdf)
      VALUES('${id}','${company}',202611,${json(payload)},'${hash}',convert_to(${quote(pdf)},'UTF8'));`;
      })
      .join("")
  );
}
