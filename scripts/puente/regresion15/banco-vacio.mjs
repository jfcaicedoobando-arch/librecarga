import { assert, lc, log, out } from "../regresion17/lib.mjs";
const a = lc(`
${out("control", "lp_balances(o,lastday)->'banks'")}${out("paridad", "lp_rate('USD',NULL,lastday)")}
INSERT INTO cuentas_bancarias(id,organization_id,alias,banco,moneda,saldo_inicial,fecha_saldo_inicial) VALUES(n,o,'Dólares vacío','BBVA','USD',0,'2026-10-01');
${out("saldoDolares", "lp_bank_at(o,n,lastday)")} ${out("conCuentaVacia", "lp_balances(o,lastday)->'banks'")}
UPDATE cuentas_bancarias SET saldo_inicial=1 WHERE id=n;
${out("pendiente", "lp_balances(o,lastday)->'banks'")}
UPDATE cuentas_bancarias SET saldo_inicial=0 WHERE id=n;
INSERT INTO tipos_cambio_dof(fecha,usd_mxn,eur_mxn) VALUES('2026-11-30',19.50,21) ON CONFLICT(fecha) DO UPDATE SET usd_mxn=excluded.usd_mxn,eur_mxn=excluded.eur_mxn;
${out("conParidad", "lp_balances(o,lastday)->'banks'")}`);
assert.equal(a.paridad, null);
assert.equal(a.control, 58);
assert.equal(a.pendiente, null);
assert.equal(a.saldoDolares, 0);
assert.equal(a.conCuentaVacia, a.control);
assert.equal(a.conParidad, a.control);
log("AF-11", a);
