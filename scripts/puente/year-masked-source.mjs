// Offline projection. Evidence, UUIDs and references have already been masked outside the repository.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkNetwork } from "./browser/apps.mjs";
import { containerName, docker, net, sql } from "./local-docker.mjs";

export function labOnly() {
  checkNetwork();
  for (const key of ["lc", "lp"]) {
    const networks = docker(["inspect", "--format", "{{json .NetworkSettings.Networks}}", containerName(key, "db")]);
    assert.deepEqual(Object.keys(JSON.parse(networks.stdout)), [net]);
    assert.equal(
      sql(
        key,
        "select current_setting('cron.launch_active_jobs')='off' and to_regclass('puente_test.migrations') is not null",
      ),
      "t",
    );
  }
}
export const inputSql = (data) =>
  "convert_from(decode('" + Buffer.from(JSON.stringify(data)).toString("base64") + "','base64'),'UTF8')::jsonb";
const uuid = /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
export function loadProjection() {
  const { items, docs, extra, lines, journals } = JSON.parse(readFileSync(0, "utf8"));
  for (const rows of [items, docs, extra, lines, journals]) {
    assert.ok(Array.isArray(rows));
    for (const r of rows) {
      for (const key of ["id", "u", "p", "candidate"]) if (r[key]) assert.match(r[key], uuid);
      if (r.ref) assert.match(r.ref, /^[A-F0-9]{18}$/);
      if (r.d) assert.match(r.d, /^2026-\d{2}-\d{2}$/);
      assert.ok(
        Object.values(r).every((v) =>
          v == null || typeof v === "number" || typeof v === "boolean" ||
          (typeof v === "string" && /^[a-zA-Z0-9_.-]{1,40}$/.test(v))
        ),
        "Only masked scalar fields are accepted",
      );
    }
  }
  const archive = [...docs, ...extra];
  const byUUID = new Map(archive.map((d) => [d.u, d]));
  assert.equal(byUUID.size, archive.length);
  assert.ok(extra.every((d) => !d.p));
  assert.equal(items.length, new Set(items.map((r) => r.id)).size);
  const events = items.map((row) => {
    const { id, kind, d, cur, a, u, ref, state } = row;
    const bank = ["opening", "statement", "receipt", "payment"].includes(kind);
    const accrual = kind === "accrual_cost" || kind === "accrual_income";
    const doc = byUUID.get(u);
    const rate = cur === "MXN" ? 1 : (!row.blocked_tc && doc?.cur === cur && Number(doc.rate)) || undefined;
    if (rate != null) assert.ok(Number.isFinite(rate) && rate > 0);
    const issue = state === "cancelled"
      ? "Falta la fecha de baja confirmada"
      : bank
      ? "Faltan extracto, movimiento o aplicación de origen"
      : accrual
      ? (state === "pending" ? "Falta el vínculo de la factura" : "Falta el expediente del devengo")
      : row.foreign_doc && !u
      ? "Falta el PDF original"
      : row.issue || !rate
      ? "Revisar soporte de origen"
      : undefined;
    const source = ({ rep_supplier: "supplier:", statement: "bank:", opening: "opening:" }[kind] ?? "") + id;
    const type = { rep_supplier: "rep", statement: "receipt", opening: a < 0 ? "payment" : "receipt" }[kind] ?? kind;
    assert.ok(
      ["sale", "sale_credit", "purchase", "rep", "receipt", "payment", "accrual_cost", "accrual_income"].includes(type),
    );
    assert.ok(Number.isFinite(a) && uuid.test(id) && d);
    return {
      source,
      kind: type,
      month: d.slice(0, 7),
      expected: row.expected === true,
      bank,
      accrual,
      priority: state === "cancelled" ? 4 : kind === "opening" ? 0 : bank ? 2 : type === "rep" ? 3 : 1,
      data: {
        state,
        date: d,
        currency: cur,
        amount: Math.abs(a),
        rate,
        reference: ref || id,
        uuid: u || undefined,
        foreign: row.foreign_doc && !u || undefined,
        rfc: "CCC010101CC1",
        issue,
        category: kind === "opening" ? "apertura_bancaria" : kind === "statement" ? "banco_sin_aplicacion" : undefined,
        bankId: kind === "opening" ? id : undefined,
        openAmount: kind === "opening" ? Math.abs(a) : undefined,
      },
    };
  });
  return { events, archive: { docs: archive, lines, journals } };
}

export function snapshot(company, archive) {
  assert.match(company, /^batch_[0-9a-f]{8}-[0-9a-f]{3}$/);
  const statement = readFileSync(new URL("./year-masked-seed.sql", import.meta.url), "utf8")
    .replace("LOCAL_COMPANY", company).replace("MASKED_INPUT", () => inputSql(archive));
  return statement;
}
export function seed(company, archive) {
  sql("lp", snapshot(company, archive));
}

export function ledger(company) {
  return JSON.parse(sql(
    "lp",
    `WITH ledger AS (
   SELECT p.id,p.periodo,p.fecha,p.tipo,p.folio,p.cfdi_uuid,m.account_code,m.cargo,m.abono
   FROM polizas p JOIN poliza_movements m ON p.id=m.poliza_id WHERE p.company_id='${company}'
 ), journal AS (SELECT id,sum(cargo-abono) net FROM ledger GROUP BY id)
 SELECT json_build_object('journals',(SELECT count(*) FROM journal),'lines',count(*),
 'unbalanced',(SELECT count(*) FROM journal WHERE net<>0),'debit',sum(cargo),'credit',sum(abono),
 'localHash',md5(string_agg(md5(row_to_json(p)::text||row_to_json(m)::text),'' ORDER BY p.id,m.id)),
 'businessHash',(SELECT md5(string_agg((to_jsonb(t)-'id')::text,'' ORDER BY (to_jsonb(t)-'id')::text)) FROM ledger t),
 'vault',(SELECT count(*) FROM cfdi_documents WHERE company_id='${company}'))
 FROM polizas p JOIN poliza_movements m ON m.poliza_id=p.id WHERE p.company_id='${company}'`,
  ));
}
