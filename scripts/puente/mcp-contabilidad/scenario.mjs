import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import { sql } from "../local-docker.mjs";
import { change, reset, sha, snapshot } from "./state.mjs";
import { period, connect } from "./client.mjs";
import { base, A, repeatFreight } from "./fixtures.mjs";
import { normalBank } from "./banks.mjs";
import { route } from "./lab.mjs";

export const M0 = (bank = true, options) =>
  base(options) +
  `INSERT INTO lc_mappings(company_id,key,account_id)
    VALUES('${A}','role:unapplied_payment','suspense');` +
  (bank ? normalBank() : "");
export const M1 = () => M0() + repeatFreight();
export const P = "lp_consultar_polizas",
  D = "lp_consultar_cfdi",
  T = "lp_consultar_balanza",
  L = "lp_consultar_auxiliar",
  F = "lp_estados_financieros",
  H = "lp_auditar_periodo",
  Q = "lp_consultar_hallazgos",
  FILE = "lp_expediente_poliza";
export const registry = new Map();
export function test(id, fn) {
  assert.match(id, /^[AIFHXR]\d\d$/);
  assert.ok(!registry.has(id));
  registry.set(id, fn);
}
export async function denied(promise, reason) {
  const r = await promise;
  assert.equal(r.isError, true, "Se esperaba denegación");
  const code = r.status ?? r.error?.code ?? r.structuredContent?.error;
  if (reason !== undefined)
    assert.ok([reason].flat().includes(code), "Se esperaba " + reason + " y se obtuvo " + code);
  assert.doesNotMatch(JSON.stringify(r), /pc_empresa_|00006000-|G1|G2|3480\.00|Flete de noviembre/);
  return code;
}
export async function allPages(client, name, filters, identifier, expectedPages) {
  let cursor, total, version;
  const rows = [],
    pages = [];
  do {
    const q = await client.read(name, { ...filters, ...(cursor ? { cursor } : {}) });
    if (total === undefined) {
      total = q.matchedCount;
      version = q.dataVersion;
    }
    assert.equal(q.dataVersion, version);
    assert.equal(q.matchedCount, total);
    const part = q.rows ?? q.accounts ?? q.candidates;
    assert.ok(part.length <= (filters.limit ?? 50));
    rows.push(...part);
    pages.push(q);
    assert.ok(pages.length <= total + 1);
    cursor = q.nextCursor;
  } while (cursor);
  assert.equal(cursor, null);
  assert.equal(new Set(rows.map((r) => r[identifier])).size, total);
  assert.equal(rows.length, total);
  if (expectedPages) assert.equal(pages.length, expectedPages);
  return { rows, pages, version, total };
}
export function normalize(v) {
  if (!v || typeof v !== "object") return v;
  if (Array.isArray(v)) return v.map(normalize);
  const skip = [
    "asOf",
    "lastContact",
    "receivedAt",
    "generatedAt",
    "consultadoEn",
    "requestId",
    "profileId",
    "issuedAt",
    "corteDatos",
    "contacto",
  ];
  return Object.fromEntries(
    Object.keys(v)
      .sort()
      .filter((k) => !skip.includes(k) && v[k] !== undefined)
      .map((k) => [k, ["cursor", "nextCursor"].includes(k) ? !!v[k] : normalize(v[k])]),
  );
}
export function record(caseInfo, role) {
  return ({ name, args, response, ms, status }) => {
    assert.ok(!/^(lp|lc)_(preparar|autorizar|ejecutar|ratificar)/.test(name) || status === "denegada");
    const output = name === "lp_perfil" ? { present: !!response?.id } : response;
    assert.doesNotMatch(
      JSON.stringify(output ?? null),
      /lp_mcp_[a-f\d]{64}|lc_mcp_[a-f\d]{64}|<cfdi:|%PDF-|xml_raw|"(?:clave|access_token|secret|token_hash|pdf|account_ori|account_dest)"\s*:/i,
    );
    const entry = {
      role,
      name,
      args: normalize(args),
      status,
      ms,
      version: output?.dataVersion,
      scope: output?.scope,
      hash: sha(normalize(output ?? null)),
      matched: output?.matchedCount,
      returned: output?.rows?.length,
      coverage: output?.coverage?.status,
      totals: output?.totals,
      error: output?.error,
    };
    if (output?.coverage?.rules) entry.rules = output.coverage.rules;
    if (output?.rows)
      entry.sample = output.rows
        .slice(0, 2)
        .map((x) => ({
          id: x.caseId ?? x.movementId ?? x.accountId ?? x.journalId ?? x.uuid,
          amount: x.amount ?? x.debit ?? x.total,
          rules: x.rules,
          balance: x.balance,
        }));
    caseInfo.responses?.push(normalize(output ?? null));
    caseInfo.calls.push(entry);
  };
}
export class Scenario {
  constructor(report, app, grants, open, directory) {
    Object.assign(this, { report, app, g: grants, open, directory });
  }
  async access(role = "primary", token = this.g[role]?.secret, app = this.app) {
    return await connect(app.port, token, record(this.report, role));
  }
  async start() {
    reset();
    this.client = await this.access();
    this.read = (name, args = {}) => this.client.read(name, { ...period, ...args });
    this.fail = (name, args, code) => denied(this.client.raw(name, { ...period, ...args }), code);
  }
  verify() {
    if (!this.before) return;
    const after = snapshot();
    if (!isDeepStrictEqual(this.before, after))
      throw Error("Diferencia de datos " + JSON.stringify({ before: this.before, after }));
    this.report.snapshots.at(-1).after = [after.lp.sha, after.lc.sha];
    this.before = undefined;
  }
  mark(label) {
    this.before = snapshot();
    this.report.snapshots.push({
      label,
      before: [this.before.lp.sha, this.before.lc.sha],
      rows: [this.before.lp.rows, this.before.lc.rows],
    });
  }
  seed(lp = M0(), lc = null, label = "M0") {
    this.verify();
    if (this.report.snapshots.length) reset();
    if (lp) change("lp", lp);
    if (lc) change("lc", lc);
    this.mark(label);
  }
  modify(statement, label, key = "lp") {
    this.verify();
    change(key, statement);
    this.mark(label);
  }
  async review(rules, extra = {}) {
    const params = { ...period, rules, ...extra };
    const summary = await this.client.read(H, params);
    for (const c of Object.values(summary.coverage.rules)) {
      assert.equal(c.evaluated + c.notEvaluated + c.excluded, c.universe);
    }
    const details = await this.client.read(Q, { ...params, dataVersion: summary.dataVersion });
    assert.equal(details.matchedCount, summary.matchedCount);
    assert.deepEqual(
      details.rows.map((x) => x.caseId),
      summary.rows.map((x) => x.caseId),
    );
    for (const r of details.rows) {
      assert.ok(r.fact && r.recommendation && r.resolution && r.hypothesis && (r.evidence.length || r.missing));
      assert.match(r.revision, /^[0-9a-f]{64}$/);
    }
    return { summary, details, cases: details.rows, coverage: details.coverage };
  }
  async view(target, what, fn, role = "lp-owner", width = 1440, key = "lp") {
    const path = target.startsWith("/") ? target : route(target);
    const session = await this.open(key, role, path, width);
    const { page } = session;
    assert.ok(page);
    let downloads = 0;
    page.on("download", () => downloads++);
    try {
      await fn(page, session);
      assert.equal(downloads, 0);
      assert.deepEqual(session.errors, []);
    } catch (e) {
      this.report.screenError = {
        issues: session.issues.slice(-8),
        errors: session.errors,
        body: (await page.locator("body").innerText()).slice(-850),
      };
      throw e;
    } finally {
      const image = this.report.id + "-" + what + "-" + width + ".png";
      await page.screenshot({ path: this.directory + "/" + image });
      this.report.images.push(image);
      await session.close();
    }
  }
  db(q, key = "lp") {
    assert.match(q, /^select /i);
    return sql(key, q);
  }
}
