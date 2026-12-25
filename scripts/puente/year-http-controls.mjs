import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { sql } from "./local-docker.mjs";
import { months } from "./year-http-data.mjs";

const digest = rows => createHash("sha256").update(JSON.stringify(rows)).digest("hex");
const compare = (a,b) => JSON.stringify(a).localeCompare(JSON.stringify(b));

export function snapshot(p) {
  const query = `
    WITH events AS (
      -- La secuencia version es global. El ordinal sirve sólo para comparar
      -- las copias. receipts coteja el número original y el UUID entre ERP.
      SELECT row_number() OVER (PARTITION BY p.kind,p.source ORDER BY p.version) AS revision,
        p.id,p.source,p.kind,p.version,p.status,p.poliza_id,p.previous_poliza_id,p.data->>'state' AS state,
        p.data->>'date' AS day,p.data->>'reference' AS ref,p.data->'amount' AS amount,p.digest,
        (SELECT z.status FROM lc_changes z WHERE z.company_id=p.company_id AND z.event_id=p.id ORDER BY seq DESC LIMIT 1) AS ack
      FROM lc_proposals p WHERE p.company_id='${p.company}'
    ), lines AS (
      SELECT j.id,j.origin,j.review_status,j.reversed_poliza_id AS rev,(j.fecha AT TIME ZONE 'America/Mexico_City')::date AS day,
        a.name AS acct,m.id AS line,m.cargo AS dr,m.abono AS cr,s.reference AS ship,m.business_segment_id AS seg
      FROM polizas j JOIN poliza_movements m ON m.poliza_id=j.id JOIN accounts a ON a.id=m.account_id AND a.company_id=j.company_id
      LEFT JOIN lc_shipments s ON s.movement_id=m.id AND s.company_id=j.company_id WHERE j.company_id='${p.company}'
    )
    SELECT json_build_object('events',coalesce((SELECT json_agg(events ORDER BY id) FROM events),'[]'),
      'lines',(SELECT json_agg(lines ORDER BY line) FROM lines),
      'journals',(SELECT count(*) FROM polizas WHERE company_id='${p.company}'),
      'changes',(SELECT count(*) FROM lc_changes WHERE company_id='${p.company}'));`;
  const result = JSON.parse(sql("lp", query));
  const postings = Map.groupBy(result.lines, l => l.id);
  assert.equal(postings.size, result.journals);
  for (const lines of postings.values()) {
    assert.ok(lines.length >= 2);
    assert.ok(lines.every(l => l.review_status === "APROBADA" && (l.dr > 0) !== (l.cr > 0)));
    assert.equal(lines.reduce((sum, l) => sum + Math.round(l.dr * 100) - Math.round(l.cr * 100), 0), 0);
  }
  const before = result.lines.filter(l => l.origin === "ADD_AUTO");
  assert.equal(before.length, 72);
  const baseline = digest(before);
  if (p.baseline) assert.equal(baseline, p.baseline, "Se alteró la contabilidad previa");
  else p.baseline = baseline;
  assert.equal(before.filter(l => l.acct === "vatIn").reduce((s,l) => s + l.dr,0),312);
  assert.equal(before.filter(l => l.acct === "vatOut").reduce((s,l) => s + l.cr,0),1248);
  const keys = new Set();
  const entries = result.events.map(e => {
    assert.equal(e.ack,e.status);
    const key = [e.kind,p.keys.get(e.source),e.revision].join("/");
    assert.ok(p.keys.has(e.source) && !keys.has(key), "Clave sin origen o repetida " + key);
    keys.add(key);
    if (e.status === "linked") assert.equal(e.poliza_id,p.company+p.keys.get(e.source));
    if (e.status === "approved") assert.ok(postings.has(e.poliza_id));
    if (["blocked","pending"].includes(e.status)) assert.equal(e.poliza_id,null);
    return [key,e.day,e.state,e.amount,e.status,Boolean(e.previous_poliza_id)];
  }).sort(compare);
  const posted = new Map(result.events.map(e => [e.poliza_id,[e.kind,p.keys.get(e.source),e.revision].join("/")]));
  const ledger = result.lines.map(l => [
    posted.get(l.id) || (l.rev ? "undo:" + posted.get(l.rev) : l.id.slice(p.company.length)),
    l.day,l.acct,l.dr,l.cr,l.ship,!!l.seg,l.rev ? posted.get(l.rev) : null,
  ]).sort(compare);
  return { ...result,entries,ledger,fingerprint:digest(result) };
}

export function receipts(p, state) {
  const rows = JSON.parse(sql("lc", `SELECT json_agg(json_build_object('id',id,'kind',kind,'source',source,
    'version',version,'status',status,'poliza_id',poliza_id,'attempts',attempts,'data',payload) ORDER BY id)
    FROM lp_outbox WHERE org='${p.org}'`));
  assert.equal(rows.length,state.events.length);
  const indexed = new Map(state.events.map(e => [e.id,e]));
  for (const row of rows) {
    const event = indexed.get(row.id);
    assert.ok(event,"Falta acuse en LP");
    for (const field of ["kind","source","version","status","poliza_id"]) assert.equal(row[field],event[field],row.kind + "/" + field);
  }
  return { rows, fingerprint:digest(rows) };
}

// Controles independientes en pesos. Cartera y bancos arrastran el saldo;
// ingresos y costos se miden exclusivamente dentro del mes.
export async function balances(p) {
  const checks = [];
  let deposits = 0;
  for (const m of months) {
    deposits += m.collected;
    const triangular = m.n * (m.n + 1) / 2;
    const control = {
      cxc: 116 * triangular - deposits, cxp: 29 * triangular, banks: deposits, revenue: 100 * m.n, costs: 25 * m.n,
    };
    const r = await p.check("reconciliation", { period: m.end });
    assert.deepEqual(r.expected,control,p.label+" LC "+m.end+" "+JSON.stringify(r.expected));
    assert.deepEqual(r.actual,control,p.label+" LP "+m.end+" "+JSON.stringify(r.actual));
    checks.push({ month:m.end,...control });
  }
  return checks;
}
