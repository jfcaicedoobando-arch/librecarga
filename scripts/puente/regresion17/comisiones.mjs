// COM-01. Cada cargo aparece una sola vez en el mayor, incluso al perder el acuse.
import {
  authorization,
  catalog,
  company as co,
  db as sql,
  literal as dbJson,
  org,
} from "../regresion19/ventas/lab.mjs";
import { buildLibreCargaProposal as build } from "../../../../LibrePaq/src/lib/librecarga/propuesta.ts";
import { getSource } from "../../../supabase/functions/librepaq-sync/sources.ts";
import assert from "node:assert/strict";
const sources = JSON.parse(sql(
  "lc",
  `
CREATE TEMP TABLE casos(rubro text, fuente text, datos jsonb, en_cola boolean);
DO $$ DECLARE
 operador uuid;
 br uuid:=gen_random_uuid(); pago uuid:=gen_random_uuid(); v uuid:=gen_random_uuid(); ef uuid:=gen_random_uuid();
 dev comisiones_devengadas;
BEGIN
 SELECT user_id INTO STRICT operador FROM organization_members WHERE organization_id='${org}' AND role='admin_org';
 SELECT * INTO STRICT dev FROM comisiones_devengadas WHERE organization_id='${org}' LIMIT 1;
 INSERT INTO crm_brokers(id,organization_id,nombre,email,comision_pct) VALUES(br,'${org}','Broker WF',br||'@example.test',10);
 INSERT INTO liquidaciones_broker(id,organization_id,broker_id,periodo,total_mxn) VALUES(pago,'${org}',br,'2026-11',500);
 INSERT INTO comisiones_broker(organization_id,comision_devengada_id,pago_factura_id,factura_id,embarque_id,broker_id,estado,liquidacion_id,comision_mxn)
 VALUES ('${org}',dev.id,dev.pago_factura_id,dev.factura_id,dev.embarque_id,br,'Liquidada',pago,500);
 INSERT INTO liquidaciones_comision(id,organization_id,vendedora_id,periodo,total_mxn)
 VALUES(v,'${org}',operador,'2026-11',300),(ef,'${org}',operador,'2026-10',200);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',operador,'role','authenticated')::text,true);
 SET LOCAL ROLE authenticated;
 PERFORM registrar_pago_liquidacion(v,'2026-11-30','Transferencia','SPEI-WF');
 PERFORM registrar_pago_liquidacion(ef,'2026-11-30','Efectivo','EF-WF');
 PERFORM crm_pagar_liquidacion_broker(pago,'2026-11-30','SPEI-BR-WF');
 RESET ROLE;
 INSERT INTO casos SELECT x.rubro,x.fuente,lp_source('${org}','commission_payment',x.fuente,'2026-11-01'),
 EXISTS(SELECT FROM lp_outbox WHERE org='${org}' AND kind='commission_payment' AND source=x.fuente AND status='queued')
 FROM (VALUES ('vendedor-transferencia',v::text),('vendedor-efectivo',ef::text),('broker','broker:'||pago::text)) x(rubro,fuente);
 IF NOT EXISTS (SELECT FROM casos WHERE rubro='broker' AND datos ? 'issue') THEN RAISE EXCEPTION 'sin cargo'; END IF;
 DELETE FROM lp_outbox WHERE org='${org}' AND source IN (v::text,'broker:'||pago);
 INSERT INTO bbva_movimientos(organization_id,cuenta_bancaria_id,fecha,concepto,referencia,cargo,abono,saldo,hash_dedupe,origen)
 SELECT '${org}','83380000-0000-4000-8000-000000000731','2026-11-30','SPEI',ref,m,0,0,h,'estado_cuenta'
 FROM (VALUES ('SPEI-WF',300,'wf1'),('SPEI-BR-WF',500,'wf2'),('SPEI-WF',300,'wf3')) t(ref,m,h);
 IF lp_source('${org}','commission_payment',v::text,'2026-11-01')->>'issue' NOT LIKE 'Hay más%'
   THEN RAISE EXCEPTION 'cargo ambiguo'; END IF;
 DELETE FROM bbva_movimientos WHERE organization_id='${org}' AND hash_dedupe='wf3';
END $$;
CREATE TEMP TABLE previo AS SELECT x.* FROM (
 SELECT r.*,lp_source('${org}','payment',r.fresh->>'support','2026-11-01') AS cartola
 FROM (SELECT c.*,lp_source('${org}','commission_payment',c.fuente,'2026-11-01') AS fresh,
   EXISTS(SELECT FROM lp_outbox WHERE org='${org}' AND kind='commission_payment' AND source=c.fuente AND status='queued') AS requeued
   FROM casos c WHERE rubro<>'vendedor-efectivo') r
 UNION ALL SELECT c.*,NULL,true,NULL FROM casos c WHERE rubro='vendedor-efectivo') x;
UPDATE lp_outbox q SET status='approved',payload=p.cartola||'{"state":"active"}'::jsonb FROM previo p WHERE q.org='${org}' AND q.kind='payment' AND q.source=p.fresh->>'support';
UPDATE lp_outbox q SET status='approved',payload=p.fresh FROM previo p WHERE q.org='${org}' AND q.kind='commission_payment' AND q.source=p.fuente AND p.fresh IS NOT NULL;
SET LOCAL ROLE authenticated;
UPDATE bbva_movimientos SET estado_conciliacion='Ignorado',motivo_ignorar='Revisión de conciliación' WHERE organization_id='${org}' AND hash_dedupe IN ('wf1','wf2');
RESET ROLE;
SELECT json_agg(z) FROM (
 SELECT p.*, lp_source('${org}','payment',p.fresh->>'support','2026-11-01') AS baja,lp_source('${org}','commission_payment',p.fuente,'2026-11-01') AS cambio FROM previo p WHERE p.fresh IS NOT NULL) z;`,
));
const roles = [["role:commission_payable", "qa_com", "205-90-312", "PASIVO", "ACREEDORA"], [
  "role:unapplied_payment",
  "qa_clr",
  "110-90-312",
  "ACTIVO",
  "DEUDORA",
]];
const ctx = {
  ...catalog,
  companyId: co,
  locked: false,
  parties: [],
  segments: [],
  options: { date: "2026-11-30" },
};
let seed = "";
for (const [key, id, code, type, nature] of roles) {
  ctx.accounts.push({ companyId: co, id, code, name: id, type, nature, currency: "MXN", isAffectable: true });
  ctx.mappings = ctx.mappings.filter((m) => m.key !== key);
  ctx.mappings.push({ company_id: co, key, account_id: id });
  seed += `INSERT INTO accounts(id,company_id,code,name,type,nature,level,sat_group_code,currency,is_affectable)
 VALUES('${id}','${co}','${code}','${id}','${type}','${nature}',3,'${code.slice(0, 3)}.90','MXN',true);
 INSERT INTO lc_mappings(company_id,key,account_id) VALUES('${co}','${key}','${id}')
 ON CONFLICT (company_id,key) DO UPDATE SET account_id=excluded.account_id;`;
}
for (const { rubro, fuente, datos, en_cola, fresh, cartola, requeued, baja, cambio } of sources) {
  assert.equal(en_cola, true);
  assert.equal(requeued, true);
  assert.equal(datos.state, "active");
  const receive = (p, status) =>
    `ack:=lc_receive(l.token_hash,jsonb_build_object('id','${p.id}','org',l.org_id,'kind','${p.kind}','source','${p.source}','version',${p.version},'data',${
      dbJson(p.data)
    }));
 IF ack->>'status' IS DISTINCT FROM '${status}' THEN RAISE EXCEPTION 'acuse %',ack; END IF;`;
  const initial = { kind: "commission_payment", source: fuente, id: crypto.randomUUID(), data: datos, version: 1 };
  const cash = rubro === "vendedor-efectivo";
  let query = seed +
    `DO $$ DECLARE l lc_links; ack jsonb; BEGIN ${authorization} ${
      receive(initial, cash ? "pending" : "blocked")
    }`;
  if (!cash) {
    assert.match(datos.issue, /Importa el cargo/);
    assert.equal(fresh.bankId, cartola.bankId);
    assert.ok(fresh.method);
    assert.equal(fresh.reference, cartola.reference);
    assert.equal(fresh.support, "bank:" + cartola.support);
    const lookup = {
      from: () => lookup,
      select: () => lookup,
      eq: () => lookup,
      is: () => lookup,
      maybeSingle: async () => ({ data: { id: cartola.support } }),
    };
    const data = await getSource(
      { ...lookup, rpc: async () => ({ data: cartola }) },
      org,
      "payment",
      fresh.support,
      "2026-11-01",
    );
    const event = {
      ...initial,
      status: "pending",
      company_id: co,
      id: crypto.randomUUID(),
      data: fresh,
      version: 2,
    };
    const charge = { ...event, id: crypto.randomUUID(), source: fresh.support, kind: "payment", data, version: 1 };
    const review = (p) => {
      const plan = build(p, ctx);
      return `ack:=lc_review(l.company_id,'${p.id}','approve',null,${dbJson(plan.poliza)},${
        dbJson(plan.movements)
      },NULL);
   IF ack->>'status' IS DISTINCT FROM 'approved' THEN RAISE EXCEPTION 'aprobación %',ack; END IF;`;
    };
    const rev = { ...charge, id: crypto.randomUUID(), data: baja, version: 2, previous_poliza_id: "original" };
    const updated = { ...event, id: crypto.randomUUID(), data: cambio, version: 3 };
    assert.equal(baja.state, "cancelled");
    const duplicate = { ...event, id: crypto.randomUUID(), source: crypto.randomUUID(), version: 1 };
    query += `${receive(event, "pending")} ${receive(charge, "pending")}
   BEGIN ${review(event)} RAISE EXCEPTION 'faltaba la póliza bancaria';
   EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_COMMISSION_BANK_PENDING' THEN RAISE; END IF; END;
   ${review(charge)} ${review(event)} ${review(event)}
   ${receive(duplicate, "pending")}
   BEGIN ${review(duplicate)} RAISE EXCEPTION 'duplicó el SPEI';
   EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_COMMISSION_BANK_USED' THEN RAISE; END IF; END;
   ${receive(updated, "blocked")} ${receive(rev, "pending")} BEGIN ${
      review(rev)
    } RAISE EXCEPTION 'cargo aplicado revertido';
   EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_COMMISSION_STILL_APPLIED' THEN RAISE; END IF; END;
   END $$;
   SELECT json_build_object('n',count(distinct m.poliza_id),
    'cash',sum(abono-cargo) FILTER(WHERE m.account_id='pc_collection_bank'),
    'debt',sum(cargo-abono) FILTER(WHERE m.account_id='qa_com'),
    'transit',sum(cargo-abono) FILTER(WHERE m.account_id='qa_clr'))
   FROM poliza_movements m JOIN lc_proposals p ON p.poliza_id=m.poliza_id WHERE p.id IN ('${event.id}','${charge.id}','${rev.id}');`;
    const result = JSON.parse(sql("lp", query));
    assert.deepEqual(result, { n: 2, cash: fresh.amount, debt: fresh.amount, transit: 0 });
    console.log("A07", rubro, result);
  }
}
