import { assert, event, ingest, lc, log, lp, mappings, out, plan, review, state } from "./lib.mjs";
for (const mon of ["MXN", "USD"]) {
  const r = lc(
    `
 INSERT INTO cuentas_bancarias(id,organization_id,alias,banco,moneda,saldo_inicial,fecha_saldo_inicial)
 VALUES(n,o,'Pagos auditoría','BBVA','${mon}',50000,'2026-11-01');
 ${out("bank", "n")}
 FOREACH v IN ARRAY ARRAY[1,9.99,10,25,50,50.01,99.99,100,101,116,250.55,500,1000,1950] LOOP
 BEGIN
 SET LOCAL ROLE authenticated;
 PERFORM registrar_pago_proveedor_atomico(d,'2026-11-26',v,'MXN','Transferencia','R-'||v,n,'',19.50);
 RESET ROLE;
 SELECT id INTO STRICT x FROM pagos_proveedor WHERE referencia='R-'||v AND proveedor_factura_id=d;
 ${
      out(
        "bad",
        "jsonb_build_object('id',x,'data',lp_source(o,'payment',x::text,cut),'cargo',(select cargo from bbva_movimientos where pago_proveedor_id=x))",
      ).replace("'bad'", "v::text")
    }
 EXCEPTION WHEN OTHERS THEN RESET ROLE;INSERT INTO results VALUES (v::text,jsonb_build_object('error',SQLERRM));END;
 END LOOP;`,
    "v numeric;",
  );
  const { ctx, seed } = mappings([
    ["bank:" + r.bank, "102-71-010", "ACTIVO", mon],
    ["role:fx_loss", "601-71-010", "GASTOS"],
    ["role:fx_gain", "402-71-010", "INGRESOS"],
    ["role:rounding", "701-71-010", "GASTOS"],
  ]);
  let approved = [], failed = [], sql = "";
  for (const [amt, v] of Object.entries(r)) {
    if (amt === "bank") continue;
    if (v.error) {
      failed.push([amt, v.error]);
      continue;
    }
    const p = event("payment", v.id, v.data);
    try {
      const pl = plan(p, ctx);
      sql += ingest(p) + review(p, pl) + out(amt, "(ack->>'status')");
      approved.push(amt);
    } catch (e) {
      failed.push([amt, v.data.fx, v.data.applications?.[0].applied, v.cargo, e.message]);
    }
  }
  if (sql) {
    const res = lp(sql, seed);
    assert.ok(Object.values(res).every((v) => v === "approved"));
  }
  assert.deepEqual(failed, []);
  assert.equal(approved.length, 14);
  log("PAGOS-" + mon, { aprobados: approved, fallos: failed });
}
