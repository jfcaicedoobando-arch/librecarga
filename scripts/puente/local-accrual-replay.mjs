/** Masked history on stdin. Native operating tables, synthetic shipment, FX and commission controls. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkNetwork } from "./browser/apps.mjs";
import { containerName, docker, net, sql } from "./local-docker.mjs";

checkNetwork();
function project(key, file, data) {
  const networks = docker([
    "inspect",
    "--format",
    "{{json .NetworkSettings.Networks}}",
    containerName(key, "db"),
  ]);
  assert.deepEqual(Object.keys(JSON.parse(networks.stdout)), [net]);
  assert.equal(
    sql(
      key,
      "SELECT to_regclass('puente_test.migrations') IS NOT NULL AND current_setting('cron.launch_active_jobs')='off'",
    ),
    "t",
  );
  const check =
    key === "lc"
      ? "SELECT (SELECT count(*) FROM conceptos_costo),count(*) FROM lp_outbox"
      : "SELECT (SELECT count(*) FROM polizas),(SELECT count(*) FROM poliza_movements),count(*) FROM lc_proposals";
  const before = sql(key, check);
  const encoded = Buffer.from(JSON.stringify(data)).toString("base64");
  const query = readFileSync(new URL(file, import.meta.url), "utf8").replace(
    "MASKED_INPUT",
    "convert_from(decode('" + encoded + "','base64'),'UTF8')::jsonb",
  );
  assert.match(query, /ROLLBACK;\s*$/);
  const result = JSON.parse(sql(key, query));
  assert.equal(sql(key, check), before);
  return result;
}

const items = JSON.parse(readFileSync(0, "utf8"))
  .items.filter(({ kind }) => ["accrual_income", "accrual_cost"].includes(kind))
  .map(({ id, kind, d, cur, a, state }) => {
    assert.match(id, /^[0-9a-f-]{36}$/i);
    assert.match(d, /^2026-\d{2}-\d{2}$/);
    assert.ok(
      ["MXN", "USD", "EUR"].includes(cur) && Number.isFinite(a) && a > 0,
    );
    assert.ok(["active", "pending"].includes(state));
    return { id, kind, d, cur, a, state };
  });
assert.ok(items.length > 0);
assert.equal(new Set(items.map((r) => r.id)).size, items.length);
const { excluded, events } = project("lc", "accrual-origin.sql", items);
assert.equal(excluded, 95);
assert.equal(events.length, items.length + 2);
const result = project("lp", "accrual-inbox.sql", events);
assert.equal(result.blocked, items.filter((r) => r.state === "pending").length);
assert.equal(result.pending, items.length - result.blocked + 2);
console.log(
  JSON.stringify({
    projected: items.length,
    syntheticCommissions: 97,
    excluded,
    ...result,
    rollback: true,
  }),
);
