import { assert, db, event, ingest, lc, log, lp, mappings, out, plan, review, state } from "./lib.mjs";
import { computeFinancialStatementsData } from "../../../../LibrePaq/src/shared/engine/financial-reports.engine.ts";
const a = lc(
  `INSERT INTO cuentas_bancarias(id,organization_id,alias,banco,moneda,saldo_inicial,fecha_saldo_inicial)
VALUES(n,o,'Cuenta octubre','BBVA','MXN',500,'2026-10-01');
${out("data", "lp_source(o,'receipt','opening:'||n,cut)")}${out("bank", "n")}`,
);
const first = event("receipt", "opening:" + a.bank, a.data),
  { ctx, seed } = mappings([["bank:" + a.bank, "102-71-008", "ACTIVO"], [
    "role:opening",
    "301-71-008",
    "CAPITAL",
  ]]);
const draft = `SET LOCAL ROLE authenticated;
PERFORM upsert_poliza_atomic(c,'{"id":"pre_01","tipo":"DIARIO","fecha":"2026-10-28T12:00:00-06:00","ejercicio":2026,"periodo":10,"concepto":"Pendiente","origin":"MANUAL","reviewStatus":"BORRADOR"}',
'[{"accountId":"cross_102-71-008","cargo":500,"abono":0},{"accountId":"cross_301-71-008","abono":500,"cargo":0}]');
RESET ROLE;`;
for (const scenario of ["sin_asiento", "borrador"]) {
  const head = (scenario === "borrador" ? draft : "") + ingest(first);
  const live = lp(head + out("p", "(SELECT data FROM lc_proposals WHERE id=ev)") + state("estado"), seed);
  const opening = plan({ ...first, data: live.p }, ctx, live.p.cutoff, { openingVerified: true });
  const result = lp(
    head + review(first, opening) + out("previo", "(select review_status from polizas where id='pre_01')") +
      out("efecto", "(ack->>'status')") + out("bancoAntes", "(lc_balances(c,'2026-11-01')->'banks')") +
      (scenario === "borrador"
        ? "SET LOCAL ROLE authenticated;PERFORM delete_poliza_atomic(c,'pre_01'); RESET ROLE;"
        : "") +
      state("despues") + out("bancoDespues", "(lc_balances(c,'2026-11-01')->'banks')"),
    seed,
  );
  assert.equal(live.p.existingBalance, 0);
  assert.equal(opening.movements.length, 2);
  assert.equal(result.efecto, "approved");
  assert.equal(result.bancoAntes, 500);
  assert.equal(result.bancoDespues, 500);
  log("A04-" + scenario, { base: live.p.existingBalance, partidas: opening.movements.length, ...result });
}
const companyId = "pc_sin_integraciones";
for (const status of ["BORRADOR", "REVISADA", "APROBADA"]) {
  const snap = JSON.parse(db(
    "lp",
    `DO $$ BEGIN
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',(SELECT user_id FROM companies WHERE id='${companyId}'))::text,true);
 SET LOCAL ROLE authenticated;
 PERFORM upsert_poliza_atomic('${companyId}','{"id":"test_draft","tipo":"DIARIO","fecha":"2026-10-11T12:00:00-06:00","ejercicio":2026,"periodo":10,"concepto":"Pendiente independiente","origin":"MANUAL","reviewStatus":"${status}"}',
 '[{"accountId":"pc_libre_gasto","cargo":123,"abono":0},{"accountId":"pc_libre_caja","abono":123,"cargo":0}]');
 RESET ROLE;
 END $$;
 SELECT json_build_object('accounts',(select json_agg(jsonb_build_object('id',id,'name',name,'code',code,'level',level,'companyId',company_id,'type',type,'nature',nature,'satGroupCode',sat_group_code,'initialBalance',initial_balance,'isAffectable',is_affectable)) from accounts where company_id='${companyId}'),
 'resumen',(select sum(cargo) from get_company_movement_summary_rpc('${companyId}',2026) where account_id='pc_libre_gasto' and periodo=10 and ejercicio=2026),
 'status',(select review_status from polizas where id='test_draft'),'movs',(select json_agg(jsonb_build_object('account_id',account_id,'poliza_id',m.poliza_id,'cargo',cargo,'abono',abono,
 'polizas',jsonb_build_object('company_id',p.company_id,'ejercicio',ejercicio,'periodo',periodo,'origin',origin))) from poliza_movements m join polizas p on p.id=m.poliza_id where p.company_id='${companyId}' and ejercicio=2026 and p.periodo<=10))`,
  ));
  const report = (rows) => computeFinancialStatementsData({ id: companyId }, snap.accounts, rows, 2026, 10);
  const before = report(snap.movs.filter((m) => m.poliza_id !== "test_draft"));
  const after = report(snap.movs);
  const movement = (data, account) => data.trialBalance.find((row) => row.id === account);
  const expense = (data) => movement(data, "pc_libre_gasto").periodCharges;
  const cash = (data) => movement(data, "pc_libre_caja").periodCredits;
  assert.equal(snap.status, status);
  assert.equal(snap.resumen, 123);
  assert.equal(expense(before), 0);
  assert.equal(expense(after), snap.resumen);
  assert.equal(cash(after) - cash(before), snap.resumen);
  assert.equal(after.incomeStatement.periodTotals.totalGastos, snap.resumen);
  assert.equal(after.incomeStatement.utilidadNeta - before.incomeStatement.utilidadNeta, -snap.resumen);
  assert.equal(after.balanceSheet.totalActivo - before.balanceSheet.totalActivo, -snap.resumen);
  assert.equal(after.balanceSheet.totalActivo, after.balanceSheet.totalPasivoMasCapital);
  log("NATIVO-" + status, {
    registrado: snap.status,
    resumen: snap.resumen,
    antes: expense(before),
    despues: expense(after),
    utilidad: after.incomeStatement.utilidadNeta,
  });
}
