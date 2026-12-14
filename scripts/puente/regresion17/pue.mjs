// FIN-01/02. Factura de prueba en LC, XML sintético, motor de LP y aprobación real en dos ROLLBACK.
import assert from "node:assert/strict";
import { getSource } from "../../../supabase/functions/librepaq-sync/sources.ts";
import { buildLibreCargaProposal as build } from "../../../../LibrePaq/src/lib/librecarga/propuesta.ts";
import { parseFiscalSource } from "../../../../LibrePaq/src/lib/librecarga/servicio.ts";
import {
  authorization,
  catalog,
  company,
  db,
  guard,
  literal,
  newInvoice,
  org,
  template,
} from "../regresion19/ventas/lab.mjs";

const src = crypto.randomUUID(), uuid = crypto.randomUUID().toUpperCase();
const fiscal = template.replace("FC112233-0000-4000-8000-000000000724", uuid).replace("PC724", "VTA911");
const pue = fiscal.replace('MetodoPago="PPD"', 'MetodoPago="PUE"').replace('FormaPago="99"', 'FormaPago="03"');
const read = (row, xml) =>
  getSource(
    {
      rpc: async () => ({ data: row }),
      storage: { from: () => ({ download: async () => ({ data: new Blob([xml]) }) }) },
    },
    org,
    "sale",
    src,
    "2026-11-01",
  );
const entity = { id: company, rfc: "PCO010101AA1" };
const pending = (data) => ({
  id: crypto.randomUUID(),
  company_id: company,
  kind: "sale",
  source: src,
  data,
  status: "pending",
});
const planContext = (p, account) => {
  const { row, document } = parseFiscalSource(entity, p);
  const transit = {
    ...catalog.accounts.find((a) => a.id === "pc_cta_cxc"),
    id: "pc_qa_transit",
    code: "110-01-992",
  };
  return {
    accounts: [...catalog.accounts, transit],
    mappings: catalog.mappings.map((m) => m.key === "clearing:receipt" ? { ...m, account_id: account } : m),
    companyId: company,
    companyRfc: entity.rfc,
    parties: [],
    segments: [{ id: "pc_ui_e2e_mar", companyId: company, isActive: true }],
    documents: [],
    options: { date: p.data.date },
    locked: false,
    cfdi: document,
    insertCfdi: row,
  };
};
const rawSql = `lp_source('${org}','sale','${src}','2026-11-01')`;
const invoice = JSON.parse(db("lc", newInvoice(src, uuid, "PPD") + `SELECT ${rawSql}`));
assert.match((await read(invoice, pue)).issue, /método de pago/);
const original = pending(await read(invoice, fiscal));
const ctx = planContext(original, "pc_collection_bank");
const ppdPlan = build(original, ctx);
assert.ok(!ppdPlan.movements.some((m) => m.accountId === "pc_collection_bank"));
assert.throws(
  () => build(original, planContext(pending({ ...original.data, xml: pue }), "pc_qa_transit")),
  /método de pago/,
);

const raw = JSON.parse(db(
  "lc",
  newInvoice(src, uuid, "PUE") + `
DO $$ DECLARE actor uuid; BEGIN
 SELECT user_id INTO STRICT actor FROM organization_members WHERE organization_id='${org}' AND role='admin_org' LIMIT 1;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',actor)::text,true);
 PERFORM registrar_pago_factura_atomico(p_factura_id=>'${src}',p_fecha_pago=>'2026-11-11',p_monto=>116,
   p_moneda=>'MXN',p_tipo_cambio=>1,p_monto_aplicado_factura=>116,p_forma_pago=>'03',p_referencia=>'CONTROL-PUE',
   p_notas=>'',p_cuenta_bancaria_id=>'83380000-0000-4000-8000-000000000731',
   p_client_request_id=>gen_random_uuid(),p_diferencia_cambiaria_mxn=>0);
END $$;
SELECT json_build_object('nov10',lp_balances('${org}','2026-11-10')->'cxc','nov11',lp_balances('${org}','2026-11-11')->'cxc','bank',lp_balances('${org}','2026-11-11')->'banks','credit',lp_source('${org}','receipt',
  (SELECT id::text FROM pagos_factura WHERE factura_id='${src}'),'2026-11-01'),'data',${rawSql})`,
));
const current = pending(await read(raw.data, pue));
assert.throws(() => build(current, planContext(current, "pc_collection_bank")), /enlace PUE/);
const context = planContext(current, "pc_qa_transit");
const correct = build(current, context);
const cash = pending(raw.credit);
cash.kind = "receipt";
const cashPlan = build(cash, {
  ...context,
  cfdi: undefined,
  documents: [context.cfdi],
  options: { date: raw.credit.date },
});
assert.deepEqual(cashPlan.movements.map((m) => [m.accountId, m.cargo, m.abono]), [
  ["pc_collection_bank", 116, 0],
  ["pc_qa_transit", 0, 116],
]);

const review = (ev, plan) =>
  `ack:=lc_review(l.company_id,'${ev.id}','approve',NULL,${literal(plan.poliza)},
  ${literal(plan.movements)},${plan.cfdi ? literal(plan.cfdi) : "NULL"});
  IF ack->>'status' IS DISTINCT FROM 'approved' THEN RAISE EXCEPTION 'Falta aprobación'; END IF;`;
const receive = (ev, version, state) =>
  `ack:=lc_receive(l.token_hash,jsonb_build_object(
  'id','${ev.id}','org',l.org_id,'kind','${ev.kind}','source','${src}','version',${version},'data',${
    literal(ev.data)
  }));
  IF ack->>'status' IS DISTINCT FROM '${state}' THEN RAISE EXCEPTION 'Acuse inesperado %',ack; END IF;`;
const start = `${guard}
 DO $$ DECLARE l lc_links; ack jsonb; BEGIN ${authorization}`;
const end = `END $$; SELECT json_build_array((lc_balances('${company}','2026-11-10')->>'banks')::numeric,
 (lc_balances('${company}','2026-11-10')->>'cxc')::numeric)`;
const stale = pending({ ...original.data, xml: pue });
const altered = { ...ppdPlan, cfdi: { ...ppdPlan.cfdi, metodo_pago: "PUE" } };
const onCredit = db(
  "lp",
  `${start}
 ${receive(stale, 1, "blocked")}
 ${receive(original, 2, "pending")}
 BEGIN
   ${review(original, altered)}
   RAISE EXCEPTION 'Aceptó método alterado en aprobación';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'LC_DOCUMENT_MISMATCH%' THEN RAISE; END IF; END;
 ${review(original, ppdPlan)}
 ${end}`,
);
assert.deepEqual(JSON.parse(onCredit), [0, 232]);
const badPlan = {
  ...correct,
  movements: correct.movements.map((m) =>
    m.accountId === "pc_qa_transit" ? { ...m, accountId: "pc_collection_bank" } : m
  ),
};
const settled = db(
  "lp",
  `${start}
 INSERT INTO accounts(id,company_id,code,name,type,nature,level,is_affectable,sat_group_code)
 VALUES('pc_qa_transit',l.company_id,'110-01-992','Enlace','ACTIVO','DEUDORA',3,true,'110.01');
 BEGIN
   UPDATE lc_mappings SET account_id='pc_collection_bank' WHERE company_id=l.company_id AND key='clearing:receipt';
   RAISE EXCEPTION 'Se aceptó el banco como enlace';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'LC_CLEARING_CONFLICT%' THEN RAISE; END IF; END;
 UPDATE lc_mappings SET account_id='pc_qa_transit' WHERE company_id=l.company_id AND key='clearing:receipt';
 BEGIN
   INSERT INTO lc_mappings(company_id,key,account_id) VALUES(l.company_id,'cash:MXN','pc_qa_transit');
   RAISE EXCEPTION 'Se aceptó el enlace como caja';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'LC_CLEARING_CONFLICT%' THEN RAISE; END IF; END;
 ${receive(current, 1, "pending")}
 BEGIN
   ${review(current, badPlan)}
   RAISE EXCEPTION 'La factura afectó el banco';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'LC_CLEARING_CONFLICT%' THEN RAISE; END IF; END;
 ${review(current, correct)}
 IF (lc_balances(l.company_id,'2026-11-10')->>'banks')::numeric<>0 THEN RAISE EXCEPTION 'Banco prematuro'; END IF;
 ${receive(cash, 2, "pending")}
 ${review(cash, cashPlan)}
 END $$;
 SELECT json_build_array(lc_balances('${company}','2026-11-10')->'cxc',lc_balances('${company}','2026-11-11')->'cxc',(lc_balances('${company}','2026-11-11')->>'banks')::numeric,
   (SELECT sum(cargo-abono) FROM poliza_movements WHERE account_id='pc_qa_transit'))`,
);
assert.equal(raw.bank, 58 + 116);
assert.deepEqual(JSON.parse(settled), [raw.nov10, raw.nov11, raw.bank, 0]);
console.log(
  JSON.stringify({
    code: "A13",
    lcCxC: [raw.nov10, raw.nov11],
    lpCxC: JSON.parse(settled).slice(0, 2),
    saldoTransito: JSON.parse(settled)[3],
  }),
);
