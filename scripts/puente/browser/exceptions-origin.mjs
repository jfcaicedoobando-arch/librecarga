/** Ejecutar tras accrual-origins.mjs sobre el par aislado de ingresos sin factura. */
import assert from "node:assert/strict";
import { login, user, call } from "../local-fixtures.mjs";
import { sql } from "../local-docker.mjs";
import { runLocal } from "./driver.mjs";

const button = (scope, name) => scope.getByRole("button", { name, exact: true });
const pick = async (page, scope, comboName, optionName) => {
  await scope.getByRole("combobox", { name: comboName }).click();
  await page.getByRole("option", { name: optionName, exact: true }).click();
};
const edge = (session, org) => (action, rest = {}) => call("lc", "/functions/v1/librepaq-sync", {
  method: "POST", token: session.access_token, body: { action, org, ...rest },
});
const snapshot = (org, company) => [
  sql("lc", `SELECT count(*), md5(string_agg(to_jsonb(q)::text, '' ORDER BY id)) FROM lp_outbox q WHERE org='${org}'`),
  sql("lp", `SELECT count(*), md5(string_agg(to_jsonb(q)::text, '' ORDER BY id)) FROM lc_proposals q WHERE company_id='${company}'`),
  sql("lp", `SELECT count(*) FROM polizas WHERE company_id='${company}'`),
];

async function concurrentReview(company, id) {
  const session = await login("lp", "lp-" + company);
  const [version, stamp] = sql("lp",
    `SELECT version,updated_at FROM lc_proposals WHERE company_id='${company}' AND id='${id}' AND status='blocked'`
  ).split("|");
  assert.ok(stamp);
  const take = () => call("lp", "/rest/v1/rpc/lc_exception_update", {
    method: "POST", token: session.access_token, body: {
      p_company: company, p_event: id, p_version: 0, p_action: "take", p_owner: null, p_note: null,
      p_event_version: Number(version), p_event_updated_at: stamp, p_cause: "invoice",
    },
  });
  const result = await Promise.all([take(), take()]);
  assert.deepEqual(result.map(r => r.status === 200 ? r.data.status : r.data.message).sort(),
    ["LC_EXCEPTION_STALE", "working"]);
  assert.equal(sql("lp", `SELECT count(*) FROM lc_exception_log WHERE company_id='${company}' AND event_id='${id}'`), "1");
}

await runLocal(async (open) => {
  const [org, company] = sql("lc", "SELECT org,company FROM lp_connections WHERE company LIKE 'support_%' AND state='paused' ORDER BY modified_at DESC LIMIT 1").split("|");
  assert.match(org, /^[a-f0-9-]{36}$/);
  assert.equal(company, "support_" + org.slice(0,12));
  assert.equal(sql("lc", "SHOW cron.launch_active_jobs"), "off");
  assert.equal(sql("lp", "SHOW cron.launch_active_jobs"), "off");
  const before = snapshot(org, company);
  assert.equal(before[2], "0");
  const manager = "lc-" + company;
  const worker = "op-" + company;
  const uid = await user("lc", worker);
  sql("lc", `BEGIN;
    INSERT INTO organization_members(organization_id,user_id,role) VALUES('${org}','${uid}','coordinador_logistico')
      ON CONFLICT(organization_id,user_id) DO NOTHING;
    INSERT INTO user_roles(user_id,role) VALUES('${uid}','coordinador_logistico')
      ON CONFLICT(user_id) DO UPDATE SET role=EXCLUDED.role;
    COMMIT;`);
  const admin = edge(await login("lc", manager), org);
  const operator = edge(await login("lc", worker), org);
  const list = async (request, filters = {}) => {
    const r = await request("exceptions", filters);
    assert.equal(r.status, 200, r.data?.error);
    return r.data;
  };
  const initial = await list(admin, { area: "operaciones" });
  assert.ok(initial.canManage);
  const expected = Number(sql("lp", `SELECT count(*) FROM lc_proposals WHERE company_id='${company}' AND kind='accrual_income' AND status='blocked'`));
  assert.ok(expected > 1);
  assert.equal(initial.total, expected);
  assert.ok(initial.owners.some(o => o.id === uid));
  assert.equal((await list(operator)).total, 0);
  const { id, shipmentId, revision } = initial.rows[0];
  assert.match(id, /^[a-f0-9-]{36}$/);
  assert.ok(shipmentId);
  const other = edge(await login("lc","lc-admin-b"), org);
  assert.equal((await other("exceptions")).status, 403);
  const concurrent = () => admin("exception-action", { id, revision, operation: "take" });
  const results = await Promise.all([concurrent(), concurrent()]);
  assert.deepEqual(results.map(r => r.status).sort(), [200,409]);
  assert.equal((await list(admin, { owner: "mine" })).total, 1);

  const dashboard = await open("lc", manager, "/contabilidad/librepaq");
  const { page } = dashboard;
  await page.getByRole("tab", { name:"Excepciones" }).click();
  const cases = page.getByRole("region", { name:"Centro de excepciones" });
  await pick(page, cases, "Área", "Operaciones");
  await cases.getByText(new RegExp("^"+expected+" casos")).waitFor();
  if (expected > 25) {
    await button(cases,"Siguiente").click();
    await cases.locator("li[data-exception]").first().waitFor();
    assert.equal(await cases.getByText("Página 2",{ exact:true }).count(), 1);
    assert.equal(await cases.locator('li[data-exception="' + id + '"]').count(), 0);
    await button(cases,"Anterior").click();
  }
  const locate = scope => scope.locator('li[data-exception="' + id + '"]');
  const detail = locate(cases);
  await button(detail, "Gestionar caso").click();
  const workerName = initial.owners.find(o => o.id === uid).name;
  await pick(page, detail, "Asignar a", workerName);
  await button(detail, "Asignar").click();
  await detail.getByText("Seguimiento actualizado.").waitFor();
  const own = await list(operator);
  assert.equal(own.total, 1);
  assert.deepEqual(own.owners, []);
  assert.equal(own.canManage, false);
  assert.equal(own.rows[0].id, id);
  for (const key of ["reason","source","date","amount","payload","xml","allocations"]) {
    assert.ok(own.rows[0][key] == null, key);
  }
  for (const action of ["status","exception-history","detail"]) assert.equal((await operator(action, { id })).status,403);
  assert.equal((await operator("exception-action", { id, revision: own.rows[0].revision, operation:"unassign" })).status,403);

  const mobile = await open("lc", worker, "/operaciones", 390);
  const task = locate(mobile.page);
  await button(task,"Gestionar caso").click();
  assert.equal(await task.getByRole("link").getAttribute("href"), "/embarques/"+shipmentId);
  assert.equal(await task.getByText(/Ver movimiento|Ver bitácora|Asignar|Tomar caso/).count(), 0);
  assert.ok(await task.evaluate(el => el.getBoundingClientRect().right <= innerWidth));
  for (const step of ["Iniciar","Listo para comprobar","Reabrir","Listo para comprobar"]) await button(task,step).click();
  await button(task,"Reabrir").waitFor();
  assert.equal((await list(admin,{ id })).rows[0].stage,"verify");
  assert.equal((await list(admin,{ stage:"closed", id })).total, 0);
  await button(cases, "Actualizar casos").click();
  await button(detail, "Reabrir").waitFor();
  await button(detail, "Ver bitácora").click();
  const history = detail.getByRole("region", { name:"Bitácora de seguimiento" });
  await history.getByText(/Asignó el caso/).waitFor();
  assert.equal(await history.getByText(/Solicitó comprobación/).count(),2);
  await concurrentReview(company, id);
  const scoped = (await list(operator)).rows[0];
  assert.equal(scoped.ownerId, uid);
  assert.equal(scoped.stage, "verify");
  assert.deepEqual(snapshot(org,company), before);
  assert.deepEqual([...dashboard.errors, ...mobile.errors], []);
  console.log(expected, "casos. Concurrencia LC 200/409 y LP working/stale, responsables independientes, permisos, móvil, reapertura y bitácora. Cola y propuestas intactas, cero pólizas.");
});
