/** Only a masked projection from stdin. Both ERP must be isolated and cron disabled. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  assertLocalDocker,
  containerName,
  docker,
  net,
  sql,
} from "./local-docker.mjs";

assertLocalDocker();
assert.equal(
  docker([
    "network",
    "inspect",
    "--format",
    "{{.Internal}}",
    net,
  ]).stdout.trim(),
  "true",
);
for (const key of ["lc", "lp"]) {
  const network = docker([
    "inspect",
    "--format",
    "{{json .NetworkSettings.Networks}}",
    containerName(key, "db"),
  ]);
  assert.deepEqual(Object.keys(JSON.parse(network.stdout)), [net]);
  assert.equal(
    sql(
      key,
      "SELECT to_regclass('puente_test.migrations') IS NOT NULL AND current_setting('cron.launch_active_jobs')='off'",
    ),
    "t",
  );
}
const { docs, journals, lines, accounts, review, items } = JSON.parse(
  readFileSync(0, "utf8"),
);
const byUuid = new Map(docs.map((doc) => [doc.u, doc]));
assert.equal(byUuid.size, docs.length);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const distinct = new Set();
const scalar = (row) =>
  Object.values(row).every(
    (value) =>
      value == null ||
      typeof value === "number" ||
      typeof value === "boolean" ||
      (typeof value === "string" && /^[a-zA-Z0-9_.-]{1,40}$/.test(value)),
  );
for (const row of [...docs, ...journals, ...lines, ...accounts]) {
  assert.ok(scalar(row));
  for (const key of ["id", "p", "u"])
    if (row[key]) assert.match(row[key], uuid);
  if (row.d) assert.match(row.d, /^2026-\d\d-\d\d$/);
  if (row.ref) assert.match(row.ref, /^[A-F0-9]{18}$/);
}
for (const {
  u,
  supplier,
  mxn,
  sub,
  discount,
  pilot,
  lines: concepts,
} of review) {
  const doc = byUuid.get(u);
  assert.ok(
    doc?.p && !distinct.has(u) && doc.dir === "RECIBIDO" && doc.s === "VIGENTE",
  );
  distinct.add(u);
  assert.match(supplier, /^ZZZ010101\d{3}$/);
  assert.ok(typeof pilot === "boolean" && concepts.length);
  assert.ok(
    Number.isSafeInteger(mxn) &&
      Number.isFinite(+sub) &&
      Number.isFinite(+discount),
  );
  for (const { code, label, a, discount: disc } of concepts) {
    assert.match(code, /^\d{8}$/);
    assert.match(label, /^[A-Z0-9 ]{1,180}$/);
    assert.ok(
      Number.isFinite(a) && Number.isFinite(disc) && a >= disc && disc >= 0,
    );
  }
  if (pilot) {
    const matches = items.filter((item) => item.u === u);
    assert.equal(matches.length, 1);
    const [source] = matches;
    assert.ok(
      source.kind === "purchase" &&
        source.state === "active" &&
        !source.issue &&
        !source.foreign_doc,
    );
    assert.equal(doc.kind, "I");
    assert.equal(concepts[0].code, "78101802");
    assert.ok(
      source.d === doc.d &&
        source.cur === doc.cur &&
        Number(source.a) === Number(doc.a),
    );
    assert.equal(concepts.length, 1);
    assert.match(concepts[0].label, /\bFLETE TERRESTRE\b/);
  }
}
const projected = review.map(
  ({ u, supplier, mxn, sub, discount, pilot, lines }) => ({
    u,
    supplier,
    mxn,
    sub,
    discount,
    pilot,
    lines: lines.map(({ code, label, a, discount }) => ({
      code,
      label,
      a,
      discount,
    })),
  }),
);
const purchases = items.filter(
  (x) => x.kind === "purchase" && distinct.has(x.u),
);
for (const row of purchases) {
  assert.ok(scalar(row));
  assert.match(row.id, uuid);
  if (row.ref) assert.match(row.ref, /^[A-F0-9]{18}$/);
}
const input = { docs, journals, lines, accounts, review: projected, purchases };
const encoded = Buffer.from(JSON.stringify(input)).toString("base64");
const statement = readFileSync(
  new URL("history-reclassification.sql", import.meta.url),
  "utf8",
).replace(
  "MASKED_INPUT",
  "convert_from(decode('" + encoded + "','base64'),'UTF8')::jsonb",
);
assert.match(statement, /ROLLBACK;\s*$/);
const snapshot = () =>
  sql(
    "lp",
    "select (select count(*) from polizas),(select count(*) from poliza_movements),count(*) from cfdi_documents",
  );
const before = snapshot();
const result = JSON.parse(sql("lp", statement));
assert.equal(snapshot(), before);
assert.equal(result.reviewed, review.length);
assert.equal(result.approved, review.filter((row) => row.pilot).length);
console.log(JSON.stringify({ ...result, rollback: true }));
