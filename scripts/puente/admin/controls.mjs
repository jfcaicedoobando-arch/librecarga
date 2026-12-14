import { verified } from "../evidence-case.mjs";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { call } from "../local-fixtures.mjs";
import { docker } from "../local-docker.mjs";
import { lc, lp, ok } from "./fixtures.mjs";
import { checkMetadata, decision } from "./permissions.mjs";

async function testSuspension(t, side) {
  const { action, detail, company, org, ident } = t;
  const { revision } = await detail(side);
  const request = randomUUID();
  const bad = await action(side, "suspend", revision, request, " ");
  assert.equal(bad.status, 400);
  const suspend = () => action(side, "suspend", revision, request);
  for (const reply of await Promise.all([suspend(), suspend()])) ok(reply, "Suspensión simultánea " + side);
  const stale = await action(side, "resume", revision);
  if (side === "lc") {
    assert.equal(stale.status, 409);
    assert.equal(lc(`SELECT count(*) FROM lp_admin_log WHERE org='${org}' AND request_id='${request}'
      AND actor='${ident.supervisor}'`), "1");
  } else {
    assert.equal(stale.data.message, "LC_STALE");
    assert.equal(lp(`SELECT count(*) FROM lc_admin_log WHERE company_id='${company}' AND request_id='${request}'
      AND actor='${ident.operator}'`), "1");
  }
}

export async function suspension(t) {
  const { org, company, received, customer, enqueue, action, detail, rpc } = t;
  const queued = enqueue();
  await testSuspension(t, "lc");
  assert.equal((await detail("lp")).remoteSuspended, true);
  assert.equal((await customer("sync")).status, 409);
  await testSuspension(t, "lp");
  // Al detener el origen y la recepción, las propuestas existentes permanecen en revisión.
  const status = ok(await rpc("accountant", "lc_review", decision(company, received, "reject")));
  assert.equal(status.status, "rejected");
  ok(await action("lc", "resume"));
  assert.equal((await detail("lc")).remoteSuspended, true);
  assert.equal((await customer("sync")).status, 409);
  const token = lc(`SELECT credential FROM lp_connections WHERE org='${org}'`);
  const raw = await call("lp", "/functions/v1/librecarga/v1/events", { token, method: "POST",
    body: { id: queued, org, source: randomUUID(), version: 1, kind: "advance", data: {
      state: "active", date: "2026-11-24", currency: "MXN", amount: 20, rate: 1, reference: "Prueba", bankId: "pc-bank",
    } } });
  assert.equal(raw.status, 409);
  assert.equal(lp(`SELECT count(*) FROM lc_proposals WHERE id='${queued}'`), "0");
  assert.equal(lc(`SELECT attempts FROM lp_outbox WHERE id='${queued}'`), "0");
  ok(await customer("pause"));
  ok(await action("lp", "resume"));
  ok(await action("lc", "diagnose"));
  assert.equal((await detail("lp")).paused, true);
  assert.equal((await customer("sync")).status, 409);
  ok(await customer("resume"));
  assert.equal(ok(await customer("sync")).delivered, 1);
  assert.equal((await detail("lp")).queued, 0, "el panel receptor ya ve la entrega");
  assert.equal((await detail("lc")).pending, (await detail("lp")).pending, "mismo corte en ambos paneles");
  verified("H08");
  assert.equal(lc(`SELECT status FROM lp_outbox WHERE id='${received}'`), "rejected");
  assert.equal(lp(`SELECT count(*) FROM lc_proposals WHERE id='${queued}'`), "1");
  checkMetadata([await detail("lp"), await detail("lc")]);
}

export async function retries(t) {
  const { org, company, customer, enqueue, action, detail, received } = t;
  lc(`UPDATE lp_connections SET last_contact_at=now()-interval '16 minutes' WHERE org='${org}'`);
  lp(`UPDATE lc_links SET last_contact_at=now()-interval '16 minutes' WHERE company_id='${company}'`);
  for (const side of ["lc", "lp"]) {
    for (let i = 0; i < 2; i++) assert.ok((await detail(side)).alerts.includes("no_contact"));
  }
  assert.equal(ok(await action("lc", "diagnose")).diagnosis, "OK");
  for (const side of ["lc", "lp"]) assert.ok(!(await detail(side)).alerts.includes("no_contact"));
  assert.equal(lp(`SELECT count(*) FROM lc_incidents WHERE company_id='${company}' AND code='no_contact' AND resolved_at IS NOT NULL`), "1");
  assert.equal(lc(`SELECT count(*) FROM lp_admin_alerts WHERE org='${org}' AND code='no_contact' AND resolved_at IS NOT NULL`), "1");
  const failed = enqueue();
  lc(`UPDATE lp_outbox SET attempts=7 WHERE id='${failed}'`);
  // El gateway local interrumpe exclusivamente el acuse del siguiente POST aceptado.
  docker(["kill", "--signal", "SIGUSR2", "pc-lp-gateway"]);
  assert.equal(ok(await customer("sync")).failed, 1);
  assert.equal(lp(`SELECT count(*) FROM lc_proposals WHERE id='${failed}'`), "1");
  assert.equal(lc(`SELECT status FROM lp_outbox WHERE id='${failed}'`), "failed");
  assert.equal(ok(await action("lc", "diagnose")).diagnosis, "OK");
  for (const side of ["lp", "lc"]) assert.ok((await detail(side)).alerts.includes("delivery_failed"));
  const blocked = enqueue();
  lc(`UPDATE lp_outbox SET status='blocked',reason='REFERENCIA-PRIVADA' WHERE id='${blocked}'`);
  const item = await detail("lc");
  assert.equal(item.retryable, 1);
  const id = randomUUID();
  const retry = () => action("lc", "retry", item.revision, id);
  for (const r of await Promise.all([retry(), retry()])) assert.equal(ok(r).retried, 1);
  assert.equal(lc(`SELECT count(*) FROM lp_admin_log WHERE request_id='${id}'`), "1");
  assert.equal(lc(`SELECT status FROM lp_outbox WHERE id='${blocked}'`), "blocked");
  assert.equal(lc(`SELECT status FROM lp_outbox WHERE id='${received}'`), "rejected");
  ok(await customer("sync"));
  assert.equal(lc(`SELECT status FROM lp_outbox WHERE id='${failed}'`), "pending");
  assert.equal(lp(`SELECT count(*) FROM lc_proposals WHERE id='${failed}'`), "1");
  ok(await action("lc", "diagnose"));
  for (const side of ["lp", "lc"]) assert.ok(!(await detail(side)).alerts.includes("delivery_failed"));

  // Fallo agotado antes de alcanzar al receptor. Un acuse perdido sí se recuperaría al leer cambios.
  const exhausted = enqueue();
  lc(`UPDATE lp_outbox SET attempts=8, status='failed', reason='LC_UNAVAILABLE' WHERE id='${exhausted}'`);
  const lastSuccess = () => lc(`SELECT last_success_at FROM lp_connections WHERE org='${org}'`);
  const before = lastSuccess();
  const empty = ok(await customer("sync"));
  assert.equal(empty.outstanding, 1);
  assert.equal(lastSuccess(), before, "un lote vacío no registra una entrega correcta");
  verified("H06");
  assert.equal(ok(await action("lc", "retry")).retried, 1);
  assert.equal(ok(await customer("sync")).delivered, 1);
  for (const side of ["lp", "lc"]) assert.equal((await detail(side)).failed, 0);
}
