// Ejecutar tras local-integration.mjs --lost-ack --correction en un laboratorio recién instalado.
import assert from "node:assert/strict";
import { call, login, fixture } from "./local-fixtures.mjs";
import { docker, net, sql } from "./local-docker.mjs";

assert.equal(docker(["network", "inspect", "--format", "{{.Internal}}", net]).stdout.trim(), "true");
const { org, company } = fixture;
const [admin, owner, accountant] = await Promise.all([
  login("lc", "lc-admin"), login("lp", "lp-owner"), login("lp", "lp-contador"),
]);
const shipment = "83380000-0000-4000-8000-000000000141";
const prefix = "83382026-0000-4000-8000-0000000000";
const cutoff = "2026-01-01";
async function post(app, path, actor, body) {
  const res = await call(app, path, { method: "POST", token: actor.access_token, body });
  assert.equal(res.status, 200, `${path} · ${res.data?.message || res.data?.error || res.status}`);
  return res.data;
}
const edge = (action, options = {}) => post("lc", "/functions/v1/librepaq-sync", admin, { org, action, ...options });
const rpc = (name, actor, args = {}) => post("lp", "/rest/v1/rpc/" + name, actor, { p_company: company, ...args });
function summary() {
  return JSON.parse(sql("lp", `SELECT json_build_array(count(distinct p.id),count(m.id),
    coalesce(sum(m.cargo),0),coalesce(sum(m.abono),0))
    FROM public.polizas p LEFT JOIN public.poliza_movements m ON m.poliza_id=p.id
    WHERE p.company_id='${company}'`));
}
const snapshot = () => ({
  journals: summary(),
  proposals: sql("lp", `SELECT count(*),md5(string_agg(id::text||status||coalesce(poliza_id,''),',' ORDER BY id))
    FROM public.lc_proposals WHERE company_id='${company}' AND source LIKE '${prefix}%'`),
  queue: sql("lc", `SELECT count(*),md5(string_agg(id::text||status||version::text,',' ORDER BY id))
    FROM public.lp_outbox WHERE org='${org}' AND source LIKE '${prefix}%'`),
});

const before = await edge("status");
assert.equal(before.link.state, "active");
assert.equal(before.link.cutoff, "2026-11-01");
const base = summary();
assert.ok(base[0] > 0, "Faltan los asientos del escenario de corrección");
await edge("revoke");
assert.equal((await edge("status")).link.state, "revoked");

// Un devengo distinto por mes, en la ventana sin conexión. Las filas no pueden llegar por el trigger normal.
sql("lc", `BEGIN; SET LOCAL ROLE postgres;
  INSERT INTO public.conceptos_venta(id, organization_id, embarque_id, descripcion, cantidad, precio_unitario, total, moneda, created_at)
  SELECT ('${prefix}'||lpad(i::text,2,'0'))::uuid, '${org}', '${shipment}', 'Prueba anual '||i, 1,
    100+i,100+i,'MXN',make_timestamptz(2026,i,8,12,0,0,'America/Mexico_City')
  FROM generate_series(1,12) i; COMMIT;`);
assert.equal(snapshot().queue, "0|");
await edge("connect", { code: await rpc("lc_issue_code", owner), cutoff });
const current = (await edge("status")).link;
assert.equal(current.state, "paused");
assert.equal(current.cutoff, cutoff);
assert.equal(sql("lp", `SELECT cutoff FROM public.lc_links WHERE company_id='${company}' AND active`), cutoff);
await edge("seed");
await edge("resume");
await Promise.all([edge("sync"), edge("sync")]);
assert.deepEqual(summary(), base, "Recibir históricos no afecta los libros");
const events = JSON.parse(sql("lp", `SELECT json_agg(json_build_object('id',id,'source',source,'day',data->>'date',
  'amount',data->'amount','status',status) ORDER BY source) FROM public.lc_proposals
  WHERE company_id='${company}' AND kind='accrual_income' AND source LIKE '${prefix}%'`));
assert.equal(events?.length, 12);
for (const [index, item] of events.entries()) {
  const month = String(index+1).padStart(2, "0");
  assert.equal(item.source, prefix+month);
  assert.equal(item.day, `2026-${month}-08`);
  assert.equal(item.amount, 101+index);
  assert.equal(item.status, "pending");
  const movement = (accountId, cargo, abono) => ({ accountId, cargo, abono, concepto: "Prueba anual", shipmentId: shipment });
  const approve = () => rpc("lc_review", accountant, {
    p_event: item.id, p_action: "approve", p_reason: "Repetición sintética 2026",
    p_poliza: { fecha: item.day, tipo: "DIARIO", concepto: "Prueba anual" },
    p_movements: [movement("pc_cta_cxc", item.amount, 0), movement("pc_cta_venta", 0, item.amount)],
  });
  const [first, second] = await Promise.all([approve(), approve()]);
  assert.ok(first.poliza_id);
  assert.equal(first.poliza_id, second.poliza_id);
}
await edge("sync");
const expected = snapshot();
assert.deepEqual(expected.journals, [base[0]+12,base[1]+24,base[2]+1278,base[3]+1278]);
assert.match(expected.proposals,/^12\|/);
assert.match(expected.queue,/^12\|/);
for (let round=1; round<=10; round++) {
  await edge("pause");
  await edge("seed");
  await edge("resume");
  await edge("sync");
  assert.deepEqual(snapshot(), expected, "Repetición anual " + round);
}
console.log("2026 sintético · 12 devengos, 24 aprobaciones concurrentes, 10 reenvíos, 12 pólizas, 24 partidas y 1,278 MXN por lado.");
