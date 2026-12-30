// Comprueba las respuestas conservadas, en lugar de aceptar dos contadores en verde.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, resolve } from "node:path";
import { gunzipSync } from "node:zlib";
import { sha } from "./state.mjs";

const [clean, upgrade] = process.argv.slice(2).map((p) => resolve(p));
const files = {};
const source = readFileSync(new URL("matrix.json", import.meta.url), "utf8");
const matrix = JSON.parse(source);
const ids = Object.keys(matrix);
assert.equal(ids.length, 60);
function bytes(folder, file) {
  const data = readFileSync(join(folder, file));
  files[(folder === clean ? "limpia/" : "actualizacion/") + file] = createHash("sha256")
    .update(data)
    .digest("hex");
  return data;
}
function json(dir, id) {
  return JSON.parse(bytes(dir, id + ".json"));
}
function check(folder, mode) {
  const suite = json(folder, "suite");
  const { meta, installation } = suite;
  assert.equal(suite.complete, true);
  assert.equal(suite.restored, true);
  assert.equal(suite.fatal, undefined);
  assert.deepEqual(suite.before, suite.after);
  assert.equal(suite.planned, 60);
  assert.deepEqual(suite.selection, ids);
  assert.deepEqual(suite.passed, ids);
  assert.deepEqual([...suite.pending, ...suite.failed], []);
  assert.deepEqual(suite.stats, { salidas: 0, downloads: 0, blocked: [] });
  assert.equal(meta.mode, mode);
  assert.equal(installation.mode, mode);
  assert.equal(meta.matrix, sha(source));
  assert.equal(meta.variants, sha(readFileSync(new URL("controls.json", import.meta.url), "utf8")));
  for (const [k, v] of Object.entries(installation.release)) assert.deepEqual(meta[k], v);
  for (const app of ["lp", "lc"]) {
    assert.match(meta[app].commit, /^[0-9a-f]{40}$/);
    assert.match(meta[app].tree, /^[0-9a-f]{40}$/);
    assert.match(meta[app].migrations.hash, /^[0-9a-f]{64}$/);
  }
  if (mode === "actualizacion") {
    const p = installation.preservation;
    assert.equal(p.before, p.after);
    assert.deepEqual(p.inventory.before, p.inventory.after);
    assert.ok(meta.lp.migrations.count - installation.initial.count >= 4);
  } else assert.deepEqual(meta.lp.migrations, installation.initial);
  const cases = {},
    rules = {},
    images = [];
  let observations = 0,
    calls = 0,
    critical = 0;
  let performance, annualMs, volume;
  for (const id of ids) {
    const item = json(folder, id);
    assert.equal(item.status, "passed", id);
    assert.equal(item.id, id);
    assert.deepEqual(item.meta, meta);
    for (const [field, value] of Object.entries(matrix[id])) assert.deepEqual(item[field], value);
    assert.ok(item.calls.length && item.snapshots.length, id);
    for (const snap of item.snapshots) {
      assert.equal(snap.before.length, 2);
      assert.deepEqual(snap.before, snap.after, id);
      observations++;
    }
    const text = gunzipSync(bytes(folder, id + ".json.gz")).toString();
    assert.equal(sha(text), item.responseHash);
    const responses = JSON.parse(text);
    assert.equal(responses.length, item.calls.length);
    const ordered = item.calls
      .map(({ role, name, args, status, hash }, index) => {
        assert.equal(hash, sha(responses[index]), id + " " + name);
        return JSON.stringify({ role, name, args, status, hash });
      })
      .sort();
    assert.equal(item.fingerprint, sha(ordered));
    for (const file of item.images) {
      assert.match(file, new RegExp("^" + id + "-[a-z-]+-(1440|390)[.]png$"));
      const shot = bytes(folder, file);
      assert.equal(shot.toString("hex", 0, 8), "89504e470d0a1a0a");
      assert.ok(shot.length > 2000);
      images.push(file);
    }
    cases[id] = { fingerprint: item.fingerprint, ms: item.ms, calls: item.calls.length, images: item.images };
    calls += item.calls.length;
    if (id[0] === "H") {
      const r = item.validation;
      assert.equal(r.rule, id);
      assert.equal(r.labels, 20);
      assert.equal(r.items.length, 20);
      assert.equal(new Set(r.items.map((x) => x.serial)).size, 20);
      assert.equal(r.items.filter((x) => x.expected).length, 10);
      assert.equal(r.abstain, 0);
      assert.equal(r.correct + r.missed, 10);
      assert.equal(r.controls, 10);
      assert.equal(r.precision, r.correct / (r.correct + r.spurious));
      assert.equal(r.recall, r.correct / (r.correct + r.missed));
      assert.ok(r.precision >= 0.95 && r.recall >= 0.95);
      if (id === "H06") assert.equal(r.critical, 10);
      critical += r.critical;
      const { items, ...metrics } = r;
      rules[id] = metrics;
    }
    if (id === "R07") {
      ({ performance, annualMs, volume } = item);
      for (const [kind, limit] of Object.entries({ page: 2000, report: 5000, monthly: 30000 })) {
        const p = performance[kind];
        const times = [...p.durations].sort((a, b) => a - b);
        assert.equal(p.sessions, 5);
        assert.ok(times.length >= 30);
        assert.equal(p.p95, times[Math.ceil(0.95 * times.length) - 1]);
        assert.ok(p.p95 > 0 && p.p95 <= limit);
      }
      assert.ok(annualMs > 0 && volume.lines === 1561);
    }
  }
  assert.ok(images.length >= 17);
  assert.equal(critical, 10);
  assert.equal(Object.keys(rules).length, 12);
  return {
    meta,
    installation,
    finished: suite.finished,
    stats: suite.stats,
    observations,
    calls,
    rules,
    critical,
    images,
    volume,
    annualMs,
    performance,
    cases,
  };
}
const a = check(clean, "limpia"),
  b = check(upgrade, "actualizacion");
assert.notEqual(a.installation.id, b.installation.id);
assert.ok(Date.parse(b.meta.start) > Date.parse(a.finished), "Instalaciones fuera de orden");
assert.deepEqual(a.installation.release, b.installation.release);
for (const k of ["seed", "zone", "rules", "node"]) assert.equal(a.meta[k], b.meta[k]);
for (const k of ["rules", "images", "volume", "calls", "observations"]) assert.deepEqual(a[k], b[k]);
const differences = ids.filter((id) => a.cases[id].fingerprint !== b.cases[id].fingerprint);
const result = { accepted: differences.length === 0, differences, clean: a, upgrade: b, files };
writeFileSync(join(upgrade, "aceptacion.json"), JSON.stringify(result, null, 2) + "\n");
assert.deepEqual(differences, [], "Respuestas diferentes entre instalaciones: " + differences.join(", "));
console.log(
  "60/60 × 2 · 240 variantes por instalación ·",
  a.calls,
  "consultas por corrida · huellas idénticas",
);
