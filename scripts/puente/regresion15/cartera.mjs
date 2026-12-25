import {
  assert,
  co,
  db,
  event,
  ingest,
  lc,
  log,
  lp,
  mappings,
  out,
  plan,
  review,
  state,
} from "../regresion17/lib.mjs";
const customer = "83380000-0000-4000-8000-000000000721";
const a = lc(`SET LOCAL ROLE authenticated;
cur:=registrar_pago_factura_atomico(p_factura_id:='83380000-0000-4000-8000-000000000723',p_fecha_pago:='2026-11-27',p_monto:=116,p_moneda:='MXN',p_tipo_cambio:=1,p_monto_aplicado_factura:=116,p_forma_pago:='03',p_referencia:='CI-FULL',p_notas:='',p_cuenta_bancaria_id:=b,p_client_request_id:=n,p_diferencia_cambiaria_mxn:=0);
RESET ROLE;
${out("source", "cur->>'pago_id'")} ${out("datos", "lp_source(o,'receipt',cur->>'pago_id',cut)")} ${
  out("saldo", "lp_balances(o,lastday)->'cxc'")
} ${out("banks", "lp_balances(o,lastday)->'banks'")}`);
const full = a.datos;
assert.match(full.relatedUuid, /^[0-9a-f-]{36}$/i);
const invoice = JSON.parse(db("lp", `
 SELECT json_build_object('companyId',company_id,'uuid',uuid,'tipoComprobante',tipo_comprobante,
   'direction',direction,'statusSat',status_sat,'moneda',moneda,'tipoCambio',tipo_cambio,
   'metodoPago',metodo_pago,'emisorRfc',emisor_rfc,'receptorRfc',receptor_rfc,'total',total)
 FROM cfdi_documents WHERE company_id='${co}' AND upper(uuid)=upper('${full.relatedUuid}')`));
assert.equal(invoice.total, 116);
assert.equal(invoice.metodoPago, "PPD");
log("origen", { bancos: a.banks, cxc: a.saldo });
function post(name, kind, side, base = full) {
  const { ctx, seed } = mappings(side);
  ctx.documents = [invoice];
  const e = event(kind, a.source, base);
  const checked = lp(ingest(e) + out("context", "lc_review_context(c,ev)"), seed);
  const pl = plan(e, { ...ctx, ...checked.context });
  if (side.length) {
    const bad = lp(
      ingest(e) + "BEGIN " + review(e, plan(e, ctx)) +
        ` EXCEPTION WHEN OTHERS THEN ${out("error", "SQLERRM")} END;` + state("vigente"),
      seed,
    );
    assert.equal(bad.error, "LC_DOCUMENT_ACCOUNT");
  }
  const result = lp(
    ingest(e) + review(e, pl) + out("estado", "(ack->>'status')") +
      out("cxc", "lc_balances(c,period_end)->'cxc'") +
      out(
        "auxiliares",
        "(select jsonb_object_agg(k,v) from (select account_id k,sum(amount) v from lc_ledger(c,period_end) where category='cxc' group by account_id) t)",
      ) + out("bancos", "lc_balances(c,period_end)->'banks'"),
    seed,
  );
  assert.equal(result.cxc, 0);
  assert.equal(result.bancos, a.banks);
  assert.ok(Object.values(result.auxiliares).every((n) => n === 0));
  log(name, { ...result, cuentas: pl.movements.map((m) => m.accountId) });
}
post("control", "receipt", []);
post("cambio de auxiliar", "receipt", [["party:customer:" + customer, "105-89-501", "ACTIVO"]]);
const { ctx, seed } = mappings([]);
ctx.documents = [invoice];
const e1 = event("receipt", a.source, full, 1),
  e2 = event("receipt", e1.source, { ...full, reference: "transitorio" }, 2),
  e3 = event("receipt", e1.source, full, 3);
console.log("AF-02");
const restored = lp(
  ingest(e1) + review(e1, plan(e1, ctx)) + state("primero") + ingest(e2) + state("segundo") +
    "PERFORM lc_review(c,ev,'reject','Revisar referencia',null,'[]');" + ingest(e3) + state("tercero") +
    out("pre", `(select count(*) from polizas where company_id=c)`) +
    review(
      e3,
      plan({ ...e3, previous_poliza_id: "p" }, { ...ctx, previousJournalDate: full.date }, full.date),
    ) + out("post", `(select count(*) from polizas where company_id=c)`),
  seed,
);
assert.equal(restored.tercero.status, "linked");
assert.equal(restored.pre, restored.post);
log("AF-08", restored);
