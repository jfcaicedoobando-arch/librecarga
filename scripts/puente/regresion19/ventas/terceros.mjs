// LOG-01. Los importes por cuenta del cliente afectan la cartera, no el ingreso.
import assert from "node:assert/strict";
import { getSource } from "../../../../supabase/functions/librepaq-sync/sources.ts";
import { buildLibreCargaProposal as build } from "../../../../../LibrePaq/src/lib/librecarga/propuesta.ts";
import { parseFiscalSource } from "../../../../../LibrePaq/src/lib/librecarga/servicio.ts";
import { authorization, catalog, company, db, guard, literal, newInvoice, org, template } from "./lab.mjs";

const third = { companyId:company,id:"qa_dta",code:"110-01-355",name:"Pagos por cuenta cliente",
  type:"ACTIVO",nature:"DEUDORA",currency:"MXN",isAffectable:true };
const entity = { id:company,rfc:"PCO010101AA1" };
const line = (label,value) => `<cfdi:Concepto ClaveProdServ="01010101" Cantidad="1" ValorUnitario="${value}" Descripcion="${label}" Importe="${value}"/>`;
for (const [own,revenue] of [[0,100],[33.33,133.33]]) {
  const source = crypto.randomUUID(), uuid = crypto.randomUUID().toUpperCase();
  const raw = JSON.parse(db("lc",`${newInvoice(source,uuid,"PPD","CUS-DTA",0,own)}
    SELECT json_build_object('doc',lp_source('${org}','sale','${source}','2026-11-01'),
      'balances',lp_balances('${org}','2026-11-10'))`));
  const xml = template.replace("FC112233-0000-4000-8000-000000000724",uuid).replace("PC724","VTA911")
    .replace('Total="116"','Total="100"').replace(/<cfdi:Impuestos .*<\/cfdi:Impuestos>/,"")
    .replace(/<cfdi:Concepto .*?\/>/,line("CUS-DTA",100-own)+(own?line("Flete",own):""));
  const data = await getSource({ rpc:async()=>({data:raw.doc}),
    storage:{from:()=>({download:async()=>({data:new Blob([xml])})})} },org,"sale",source,"2026-11-01");
  assert.equal(data.xml,xml);
  assert.equal(data.allocations.find(a=>a.thirdParty)?.amount,100-own);
  const p = { id:crypto.randomUUID(),company_id:company,kind:"sale",source,data,status:"pending" };
  const { row,document } = parseFiscalSource(entity,p);
  const plan = build(p,{
    accounts:[...catalog.accounts,third],mappings:[...catalog.mappings,{company_id:company,key:"role:third_party",account_id:third.id}],
    companyId:company,companyRfc:entity.rfc,parties:[],segments:[{id:"pc_ui_e2e_mar",companyId:company,isActive:true}],
    documents:[],options:{date:data.date},locked:false,cfdi:document,insertCfdi:row,
  });
  const lp = JSON.parse(db("lp",`${guard}
    INSERT INTO accounts(id,company_id,code,name,type,nature,level,sat_group_code,currency,is_affectable)
    VALUES('qa_dta','${company}','110-01-355','Pagos por cuenta cliente','ACTIVO','DEUDORA',3,'110.01','MXN',true);
    INSERT INTO lc_mappings(company_id,key,account_id) VALUES('${company}','role:third_party','qa_dta');
    DO $$ DECLARE l lc_links; ack jsonb; BEGIN
      ${authorization}
      ack:=lc_receive(l.token_hash,jsonb_build_object('id','${p.id}','org',l.org_id,'kind','sale','source','${source}',
        'version',1,'data',${literal(data)}));
      IF ack->>'status' IS DISTINCT FROM 'pending' THEN RAISE EXCEPTION 'Acuse inesperado %',ack; END IF;
      ack:=lc_review(l.company_id,'${p.id}','approve',null,${literal(plan.poliza)},${literal(plan.movements)},${literal(plan.cfdi)});
      IF ack->>'status' IS DISTINCT FROM 'approved' THEN RAISE EXCEPTION 'Aprobación fallida %',ack; END IF;
    END $$;
    SELECT lc_balances('${company}','2026-11-10') || jsonb_build_object('third',
      (SELECT sum(abono-cargo) FROM poliza_movements WHERE account_id='qa_dta'))`));
  assert.equal(lp.third,100-own);
  for (const b of [raw.balances,lp]) {
    assert.equal(b.revenue,revenue);
    assert.equal(b.cxc,216);
  }
}
console.log("LOG-01 · DTA completo y mixto. Coinciden ingresos propios y CxC, con el saldo de terceros separado.");
