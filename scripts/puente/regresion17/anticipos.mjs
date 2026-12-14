import { assert, event, ingest, lc, log, lp, mappings, out, plan, review, state } from "./lib.mjs";
const payment = (dt) =>
  `SET LOCAL ROLE authenticated;
SELECT id INTO x FROM registrar_anticipo_proveedor(s,10,'MXN','${dt}',1,'Transferencia','AD-CENT',b,NULL,NULL,gen_random_uuid());
RESET ROLE;`;
const { ctx, seed } = mappings([["role:advance_supplier", "120-71-001", "ACTIVO"]]);
for (const amt of [10, 9.99, 10.01, 9.98]) {
  const a = lc(`${payment("2026-11-20")}
 ${out("id", "x")} ${out("advance", "lp_source(o,'advance',x::text,cut)")}
 BEGIN
 SET LOCAL ROLE authenticated;
 PERFORM devolver_anticipo_proveedor(x,${amt},'2026-11-23',b,'R-AUD','Devolución completa de prueba','Bancario');
 RESET ROLE;
 ${out("refund", "lp_source(o,'advance_refund',x::text,cut)")}
 ${out("estado", "(SELECT estado FROM anticipos_proveedor WHERE id=x)")}
 ${out("saldo", "(SELECT saldo_disponible FROM anticipos_proveedor WHERE id=x)")}
 ${out("banks", "(lp_balances(o,lastday)->'banks')")}
 EXCEPTION WHEN OTHERS THEN RESET ROLE; ${out("error", "SQLERRM")} END;`);
  if (amt !== 10) assert.match(a.error, /LC_ANTICIPO_DEVOLUCION_TOTAL/);
  else assert.equal(a.error, undefined);
  if (a.error) {
    log("DEV-CONTROL", { amt, error: a.error });
    continue;
  }
  let sql = "";
  for (const kind of ["advance", "advance_refund"]) {
    const e = event(kind, a.id, kind === "advance" ? a.advance : a.refund);
    const pl = plan(e, ctx);
    sql += ingest(e) + review(e, pl) + out(kind, "(ack->>'status')");
  }
  const b = lp(
    sql + out("saldo", "(SELECT sum(cargo-abono) FROM poliza_movements WHERE account_id='cross_120-71-001')") +
      out("banks", "(lc_balances(c,period_end)->'banks')"),
    seed,
  );
  assert.equal(b.saldo, 0);
  assert.equal(a.banks, b.banks);
  log("DEVOLUCION", { amt, estado: a.estado, saldo: a.saldo, lcBanco: a.banks, lp: b });
}
for (const dt of ["2026-11-09", "2026-11-10"]) {
  const a = lc(`
 ${out("fecha", "'" + dt + "'::date")} ${
    out("primerDia", "(select fecha_saldo_inicial from cuentas_bancarias where id=b)")
  }
 BEGIN ${payment(dt)}
 ${out("id", "x")} ${out("evento", "lp_source(o,'advance',x::text,cut)")}
 ${out("emite", "(lp_source(o,'advance',x::text,cut)->>'state')")}
 ${out("saldoBanco", "saldo_cuenta_bancaria(b)")}
 ${out("reconcilia", "(lp_balances(o,lastday)->'banks')")}
 EXCEPTION WHEN OTHERS THEN RESET ROLE; ${out("error", "SQLERRM")} END;`);
  if (dt < a.primerDia) assert.match(a.error, /LC_ANTICIPO_FECHA_BANCO/);
  else assert.equal(a.error, undefined);
  if (a.error) {
    log("SALDO-INICIAL", a);
    continue;
  }
  const p = event("advance", a.id, a.evento);
  const b = lp(
    ingest(p) + review(p, plan(p, ctx)) + out("estado", "(ack->>'status')") +
      out("banco", "(lc_balances(c,period_end)->'banks')"),
    seed,
  );
  assert.equal(a.reconcilia, b.banco);
  assert.equal(b.banco, 48);
  delete a.evento;
  delete a.id;
  log("SALDO-INICIAL", { ...a, lp: b });
}
const future = lc(`
 INSERT INTO cuentas_bancarias(id,organization_id,alias,banco,moneda,saldo_inicial,fecha_saldo_inicial) VALUES(n,o,'USD demo','BBVA','USD',100,'2026-11-01');
 SET LOCAL ROLE authenticated;
 SELECT id INTO x FROM registrar_anticipo_proveedor(s,10,'USD','2026-11-20',18.5,'Transferencia','AD-FUT',n,NULL,NULL,gen_random_uuid());
 RESET ROLE;
 BEGIN SET LOCAL ROLE authenticated;
 PERFORM aplicar_anticipo_a_factura(x,d,10,today+30,gen_random_uuid());
 RESET ROLE;
 ${out("disponible", "(select saldo_disponible from anticipos_proveedor where id=x)")}
 ${out("fecha", "(select fecha_aplicacion from anticipos_aplicaciones where anticipo_id=x)")}
 EXCEPTION WHEN OTHERS THEN RESET ROLE; ${out("error", "SQLERRM")} END;`);
assert.match(future.error, /LC_PAGO_FECHA_FUTURA/);
log("A08/A12", future);
