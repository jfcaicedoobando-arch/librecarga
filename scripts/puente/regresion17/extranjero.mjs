import { foreignRow } from "../../../../LibrePaq/src/lib/librecarga/extranjero.ts";
import { assert, co, db, event, ingest, lc, log, lp, mappings, out, plan, review, state } from "./lib.mjs";
const company = { id: co, rfc: "PCO010101AA1", name: "Empresa Sintética" };
const category = "83380000-0000-4000-8000-000000000826";
const party = JSON.parse(
  db(
    "lp",
    `SELECT json_build_object('id',id,'companyId',company_id,'rol',rol,'nombre',nombre,'idFiscal',id_fiscal,'pais',pais,'cuentaContrapartidaCode',cuenta_contrapartida_code)
 FROM third_parties WHERE company_id='${co}' AND id='pc_proveedor_ext827'`,
  ),
);
for (const mode of ["normal", "cuenta", "gastos", "iva"]) {
  const vat = mode === "iva" ? 16 : 0;
  const data = lc(`
 INSERT INTO cuentas_bancarias(id,organization_id,alias,banco,moneda,saldo_inicial,fecha_saldo_inicial)
 VALUES(n,o,'Prueba USD','BBVA','USD',2000,'2026-11-01');
 INSERT INTO proveedor_facturas(organization_id,proveedor_id,categoria_presupuesto_id,folio_proveedor,moneda,subtotal,iva,total,
 estado,estado_aprobacion,fecha_emision,tipo_cambio_usd,embarque_id)
 SELECT o,s,categoria_presupuesto_id,'AUD-233-1','USD',100,${vat},100+${vat},'Vigente','aprobada','2026-11-24',18.5,embarque_id
 FROM proveedor_facturas WHERE id=d RETURNING id INTO x;
 ${out("newId", "x")}
 ${out("factura", "lp_source(o,'purchase',x::text,cut)")}
 SET LOCAL ROLE authenticated;
 PERFORM registrar_pago_proveedor_atomico(x,'2026-11-26',100+${vat},'USD','Transferencia','AUD-FOREIGN',n,'',18.50);
 RESET ROLE;
 SELECT id INTO STRICT y FROM pagos_proveedor WHERE proveedor_factura_id=x;
 ${out("pagoId", "y")} ${out("pago", "lp_source(o,'payment',y::text,cut)")}
 ${out("lcCXP", "(lp_balances(o,lastday)->'cxp')")} ${out("lcCostos", "(lp_balances(o,lastday)->'costs')")}
`);
  const hash = "7".repeat(64);
  const f = { ...data.factura, support: "sha256:" + hash };
  delete f._xml;
  delete f._pdf;
  if (mode === "iva") {
    assert.match(f.issue, /subtotal extranjero/);
    const blocked = lp(
      `INSERT INTO storage.objects(bucket_id,name,metadata)
    VALUES('librecarga-pdf',l.org_id||'/${hash}.pdf','{"mimetype":"application/pdf","size":1050}');` +
        ingest(event("purchase", data.newId, f)) + state("factura"),
    );
    assert.equal(blocked.factura.status, "blocked");
    log("A10", blocked);
    continue;
  }
  assert.ok(!f.issue, f.issue);
  const bill = event("purchase", data.newId, f), pay = event("payment", data.pagoId, data.pago);
  let extra = [["bank:" + data.pago.bankId, "102-71-007", "ACTIVO", "USD"]];
  if (mode === "cuenta") extra.push(["party:supplier:" + f.thirdParty, "201-71-007", "PASIVO", "USD"]);
  if (mode === "gastos") extra.push(["category:purchase:" + category, "601-71-008", "GASTOS", "USD"]);
  const { ctx, seed } = mappings(extra);
  ctx.parties = [party];
  const insertCfdi = await foreignRow(company, bill, party);
  if (mode === "cuenta") {
    assert.throws(() => plan(bill, { ...ctx, insertCfdi }, f.date, { thirdPartyId: party.id }), /auxiliar/);
    ctx.parties = [{ ...party, cuentaContrapartidaCode: "201-71-007" }];
  }
  const a = plan(bill, { ...ctx, insertCfdi }, f.date, { thirdPartyId: party.id }), b = plan(pay, ctx);
  const wrong = structuredClone(b);
  wrong.movements.find((m) => m.cargo > 0).accountId = "pc_cxp_ext827";
  const res = lp(
    `
 INSERT INTO storage.objects(bucket_id,name,metadata) VALUES('librecarga-pdf',l.org_id||'/${hash}.pdf','{"mimetype":"application/pdf","size":1050}');
 ${ingest(bill)} ${state("factura")} ${review(bill, a)} ${out("apruebaFactura", "(ack->>'status')")}
 ${ingest(pay)} ${state("pago")}
 ${
      mode === "cuenta"
        ? `BEGIN ${
          review(pay, wrong)
        } RAISE EXCEPTION 'aceptó otro auxiliar'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_SUPPLIER_ACCOUNT_CHANGED' THEN RAISE; END IF; END;`
        : ""
    }
 ${review(pay, b)} ${out("apruebaPago", "(ack->>'status')")}
 ${out("cxp", "(lc_balances(c,period_end)->'cxp')")} ${out("costos", "(lc_balances(c,period_end)->'costs')")}
 ${out("rentabilidad", "(select sum(costs) from lc_profit where company_id=c and periodo=11)")}
 ${
      out(
        "auxiliares",
        "(SELECT jsonb_object_agg(aa,saldo) FROM (SELECT m.account_id aa,sum(m.abono-m.cargo) saldo FROM poliza_movements m JOIN lc_proposals e ON e.poliza_id=m.poliza_id WHERE e.source IN ('" +
          bill.source + "','" + pay.source + "') AND m.account_code LIKE '201%' GROUP BY m.account_id) AS z)",
      )
    }
`,
    seed + (mode === "cuenta"
      ? ` UPDATE third_parties SET cuenta_contrapartida_code='201-71-007' WHERE company_id='${co}' AND id='pc_proveedor_ext827';`
      : ""),
  );
  assert.equal(res.apruebaFactura, "approved");
  assert.equal(res.apruebaPago, "approved");
  assert.equal(res.cxp, data.lcCXP);
  assert.equal(res.costos, data.lcCostos);
  assert.equal(res.rentabilidad, res.costos);
  assert.deepEqual(Object.values(res.auxiliares), [0]);
  if (mode === "cuenta") assert.deepEqual(res.auxiliares, { "cross_201-71-007": 0 });
  log("A03/A11-" + mode, {
    lcCxP: data.lcCXP,
    lcCostos: data.lcCostos,
    origen: [data.factura.issue ?? null, data.pago.issue ?? null],
    lp: res,
  });
}
