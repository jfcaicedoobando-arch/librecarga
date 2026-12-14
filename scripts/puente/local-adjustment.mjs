// Ejecutar con Bun sobre la demo PC. Se revierte cada transacción, también los apuntes de prueba.
import assert from "node:assert/strict";
import { assertLocalDocker, containerName, docker, net, sql } from "./local-docker.mjs";
import { fixture } from "./local-fixtures.mjs";
import { buildLibreCargaProposal as build } from "../../../LibrePaq/src/lib/librecarga/propuesta.ts";

assertLocalDocker();
assert.equal(net, "pc-puente-interno");
assert.equal(docker(["network","inspect",net,"--format","{{.Internal}}"]).stdout.trim(),"true");
for (const key of ["lc","lp"]) {
  const links = docker(["inspect","--format","{{json .NetworkSettings.Networks}}",containerName(key,"db")]).stdout;
  assert.deepEqual(Object.keys(JSON.parse(links)), [net]);
}
const {org, company}=fixture;
const literal=value=>"'"+JSON.stringify(value).replaceAll("'","''")+"'::jsonb";
const db=(key,input)=>docker(["exec","-i",containerName(key,"db"),"psql","-U",key==="lc"?"postgres":"supabase_admin",
  "-d","postgres","-XqAt","-v","ON_ERROR_STOP=1"],{input:"BEGIN;\n"+input+"\nROLLBACK;"}).stdout.trim();
const invoices=JSON.parse(db("lc",`
CREATE TEMP TABLE samples AS SELECT NULL::jsonb AS payload WHERE false;
DO $$
DECLARE
 reviewer uuid; doc uuid; supplier uuid:=gen_random_uuid(); payment uuid; data jsonb;
BEGIN
 SELECT user_id INTO STRICT reviewer FROM organization_members WHERE organization_id='${org}' AND role='admin_org';
 INSERT INTO proveedores(id,organization_id,nombre,categoria,tipo,origen_proveedor)
 VALUES(supplier,'${org}','Naviera de prueba ajuste','Logistico','Naviera','Nacional');
 INSERT INTO proveedor_facturas(organization_id,proveedor_id,categoria_presupuesto_id,folio_proveedor,moneda,subtotal,iva,total,
    estado,estado_aprobacion,fecha_emision,uuid_fiscal,rfc_proveedor)
 VALUES('${org}',supplier,'83380000-0000-4000-8000-000000000826','LP-AJUSTE-1','MXN',100,16,116,
    'Vigente','aprobada','2026-11-15',gen_random_uuid(),'AAA010101AAA') RETURNING id INTO doc;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',reviewer,'role','authenticated')::text,true);
 FOREACH doc IN ARRAY ARRAY[doc,'83380000-0000-4000-8000-000000000827'::uuid] LOOP
  SET LOCAL ROLE authenticated;
  payment:=cerrar_factura_proveedor_sin_pago(doc,'condonacion','Referencia reservada de prueba');
  RESET ROLE;
  data:=lp_source('${org}','adjustment',payment::text,'2026-11-01');
  IF lp_open_at('${org}','purchase',doc,fecha_negocio_mx()) IS DISTINCT FROM 0 OR data?'issue'
     OR data->>'support' IS NULL OR data::text LIKE '%Referencia reservada%' OR data::text LIKE '%'||reviewer||'%'
     OR NOT EXISTS(SELECT FROM lp_outbox WHERE org='${org}' AND source=payment::text AND kind='adjustment')
     THEN RAISE EXCEPTION 'Cierre sin pago sin acreditar'; END IF;
  INSERT INTO samples VALUES(jsonb_build_object('source',payment,'data',data));
 END LOOP;
END $$;
SELECT jsonb_agg(payload ORDER BY payload->'data'->>'currency') FROM samples;`));
assert.equal(invoices.length,2);
const catalog=JSON.parse(sql("lp",`SELECT jsonb_agg(jsonb_build_object('id',id,'code',code,'name',name,
  'currency',currency,'isAffectable',is_affectable,'companyId',company_id,'type',type,'nature',nature))
  FROM accounts WHERE company_id='${company}'`));
for(const {source,data} of invoices){
  const payable=data.currency==="MXN"?"pc_collection_unknown":"pc_cxp_ext827";
  const expected=data.currency==="MXN"?116:37000;
  const mappings=[{company_id:company,key:"role:payable",account_id:payable},
    {company_id:company,key:"role:adjustment",account_id:"pc_cta_venta"}];
  const plan=build({company_id:company,kind:"adjustment",source,data,status:"pending"},
    {companyId:company,accounts:catalog,mappings,options:{date:data.date},parties:[],documents:[],locked:false});
  assert.deepEqual(plan.movements.map(m=>[m.cargo,m.abono]),[[expected,0],[0,expected]]);
  const payload=literal(data);
  db("lp",`
    INSERT INTO lc_mappings(company_id,key,account_id) VALUES
      ('${company}','role:payable','${payable}'),('${company}','role:adjustment','pc_cta_venta')
      ON CONFLICT(company_id,key) DO UPDATE SET account_id=excluded.account_id;
    DO $$
    DECLARE link lc_links; event_id uuid:=gen_random_uuid(); response jsonb; before_bal jsonb; after_bal jsonb;
    BEGIN
      SELECT * INTO STRICT link FROM lc_links WHERE company_id='${company}' AND org_id='${org}' AND active;
      PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',user_id,'role','authenticated')::text,true)
        FROM companies WHERE id=link.company_id;
      before_bal:=lc_balances(link.company_id,'${data.date}');
      response:=lc_receive(link.token_hash,jsonb_build_object('id',event_id,'org',link.org_id,'kind','adjustment',
         'source','${source}','version',1,'data',${payload}));
      IF response->>'status' IS DISTINCT FROM 'pending' THEN RAISE EXCEPTION 'Ajuste bloqueado'; END IF;
      BEGIN
        PERFORM lc_review(link.company_id,event_id,'approve',NULL,${literal(plan.poliza)},
          jsonb_set(${literal(plan.movements)},'{1,accountId}','"pc_collection_bank"'));
        RAISE EXCEPTION 'Ajuste bancario no rechazado';
      EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'LC_ADJUSTMENT_ACCOUNTS' THEN RAISE; END IF; END;
      response:=lc_review(link.company_id,event_id,'approve',NULL,${literal(plan.poliza)},${literal(plan.movements)});
      after_bal:=lc_balances(link.company_id,'${data.date}');
      IF response->>'status' IS DISTINCT FROM 'approved' OR before_bal->'banks' IS DISTINCT FROM after_bal->'banks'
        OR (before_bal->>'cxp')::numeric-(after_bal->>'cxp')::numeric IS DISTINCT FROM ${expected}
        THEN RAISE EXCEPTION 'Importe o banco incorrecto'; END IF;
    END $$;`);
  console.log("P2-03 ajuste",data.currency,expected,"MXN. Autorización, contrapartida, saldo y banco OK.");
}
