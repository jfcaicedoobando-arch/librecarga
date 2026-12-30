import { createHash } from "node:crypto";
import { A, org, json, uid } from "./fixtures.mjs";

const hash = "c".repeat(64);
export const bank = (n) => uid(1000 + n);
export const statement = (n, month) => uid(2000 + 100 * n + month);
export const source = (n, month, index) => uid(100000 + n * 10000 + month * 100 + index);
export function bankCatalog(accounts) {
  const data = accounts.map(([n, , currency = "MXN"]) => ({
    bankId: bank(n),
    currency,
    bank: "BBVA",
    last4: String(n).padStart(4, "0"),
  }));
  return `SELECT public.erp27_publish_banks('${hash}','${org}',${json(data)});
    ${accounts
      .map(
        ([n, id]) => `INSERT INTO lc_mappings(company_id,key,account_id)
      VALUES('${A}','bank:${bank(n)}','${id}') ON CONFLICT DO NOTHING;`,
      )
      .join("\n")}`;
}
export function statementSql(n, month, entries = [], currency = "MXN", opening = 0, options = {}) {
  const day = (d) => `2026-${String(month).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const lines = entries.map(([d, amount, reference, , description], i) => ({
    id: source(n, month, i),
    date: day(d),
    reference,
    description: description ?? "Movimiento de laboratorio",
    amount,
    page: 1,
  }));
  const id = statement(n, month);
  const digest = "sha256:" + createHash("sha256").update(id).digest("hex");
  const initial = {
    org,
    id,
    bankId: bank(n),
    version: 1,
    status: "received",
    currency,
    support: digest,
    from: day(options.start ?? 1),
    to: day(options.end ?? new Date(Date.UTC(2026, month, 0)).getUTCDate()),
  };
  const verified = {
    ...initial,
    version: 2,
    status: "verified",
    opening,
    closing: (Math.round(opening * 100) + lines.reduce((sum, l) => sum + Math.round(l.amount * 100), 0)) / 100,
    lines,
  };
  const send = `SELECT public.erp27_receive_bank('${hash}',${json(initial)},false);`;
  return `INSERT INTO storage.objects(bucket_id,name,metadata)
    VALUES('librecarga-bank',public.erp27_receive_bank('${hash}',${json(initial)},true)->>'objectName',
      '{"mimetype":"application/pdf","size":500}');
    ${send}
    ${options.pending ? "" : `SELECT public.erp27_receive_bank('${hash}',${json(verified)},false);`}
    ${entries
      .map((entry, i) =>
        entry[3]
          ? `UPDATE bank_statement_lines SET matched_movement_id='${entry[3]}'
      WHERE company_id='${A}' AND id=(SELECT line_id FROM erp27_bank_origin WHERE source_id='${source(n, month, i)}' AND company_id='${A}');`
          : "",
      )
      .join("\n")}`;
}
export function normalBank(second = false) {
  const entries = [
    [8, 4640, "C1", "C1-0"],
    [12, -3480, "G1", "G1-2"],
    [19, -116, "G2", "G2-2"],
    [25, -250, "T1", "T1-1"],
  ];
  if (second) entries.push([12, -3480, "G3", "G3-2"]);
  return bankCatalog([[1, "cash"]]) + statementSql(1, 11, entries, "MXN", 20000);
}
export function groupMatch(line, mid, jid, value) {
  return `INSERT INTO bank_statement_matches(id,company_id,bank_line_id,movement_id,poliza_id,matched_amount,match_type)
    SELECT 'match-${mid}','${A}',line_id,'${mid}','${jid}',${value},'MANUAL' FROM erp27_bank_origin
      WHERE company_id='${A}' AND source_id='${line}';`;
}
