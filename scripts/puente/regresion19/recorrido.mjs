import { verified } from "../evidence-case.mjs";
// Ejecutar desde los dos árboles hermanos del laboratorio. Esta prueba crea una empresa sintética independiente.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { address, call, login, user, email } from "../local-fixtures.mjs";
import { sql, assertLocalDocker, docker, net, containerName } from "../local-docker.mjs";
import { buildLibreCargaProposal } from "../../../../LibrePaq/src/lib/librecarga/propuesta.ts";
assertLocalDocker();
assert.equal(net,"pc-puente-interno");
assert.equal(docker(["network","inspect",net,"--format","{{.Internal}}"]).stdout.trim(),"true");
for(const k of ["lc","lp"]){
  assert.equal(await (await fetch(address(k)+"/health",{redirect:"error"})).text(),"puente-local-"+k);
  assert.equal(sql(k,"SHOW cron.launch_active_jobs"),"off");
  for(const s of ["db","gateway","auth","edge","rest","storage"]){
    const networks=JSON.parse(docker(["inspect","--format","{{json .NetworkSettings.Networks}}",containerName(k,s)]).stdout);
    assert.deepEqual(Object.keys(networks),[net]);
  }
}
const org=randomUUID(), slug=org.slice(0,8), co="pc_wf_"+slug, ws="ws_"+slug;
assert.match(org,/^[0-9a-f]{8}-[0-9a-f-]{27}$/);
const cut="2026-11-01", day="2026-11-24", rfc="WFL010101AA1";
const roles=["wf-admin-","wf-owner-","wf-ct-"].map(x=>x+slug);
const [admin,owner,ct]=await Promise.all(roles.map((role,i)=>user(i?"lp":"lc",role)));
const [a,o,t]=await Promise.all(roles.map((role,i)=>login(i?"lp":"lc",role)));
const get=(k,q)=>sql(k,q);
const lc=q=>get("lc",q), lp=q=>get("lp",q);
const ok=(r,label="")=>{if(r.status<200||r.status>=300)throw Error(label+" HTTP "+r.status+" "+(r.data?.message??r.data?.error??"sin respuesta"));return r.data;};
const request=(k,route,body,token)=>call(k,route,{token,method:body?"POST":"GET",body});
const edge=(action,opts={})=>request("lc","/functions/v1/librepaq-sync",{org,action,...opts},a.access_token);
const rpc=(name,params,auth=o)=>request("lp","/rest/v1/rpc/"+name,{p_company:co,...params},auth.access_token);
const read=async()=>ok(await request("lp","/rest/v1/lc_proposals?company_id=eq."+co+"&order=version.desc",undefined,t.access_token));
const evt=async id=>(await read()).find(x=>x.source===id);
const sync=async()=>ok(await edge("sync"),"Sinc");
const count=()=>Number(lp(`SELECT count(*) FROM polizas WHERE company_id='${co}'`));
console.log("Laboratorio independiente",co);
lc(`BEGIN;
INSERT INTO organizations(id,nombre,rfc,onboarding_completado) VALUES ('${org}','Workflow ${slug}','${rfc}',true);
INSERT INTO organization_members(organization_id,user_id,role) VALUES ('${org}','${admin}','admin_org');
INSERT INTO user_roles(user_id,role) VALUES ('${admin}','admin_org') ON CONFLICT(user_id) DO UPDATE SET role='admin_org';
INSERT INTO configuracion(organization_id,categoria,clave,valor) VALUES('${org}','empresa','rfc',to_jsonb('${rfc}'::text)) ON CONFLICT(organization_id,categoria,clave) DO UPDATE SET valor=EXCLUDED.valor;
COMMIT;`);
lp(`BEGIN;
INSERT INTO organizations(id,name,owner_user_id) VALUES('${ws}','Despacho WF ${slug}','${owner}');
INSERT INTO companies(id,user_id,organization_id,name,rfc,regimen_fiscal,codigo_postal)
VALUES('${co}','${owner}','${ws}','Workflow ${slug}','${rfc}','601','64000');
INSERT INTO workspace_members(id,workspace_id,user_id,email,role,status,invited_by)
VALUES('m_${slug}','${ws}','${ct}','${email(roles[2])}','CONTADOR','ACTIVO','${owner}');
INSERT INTO company_member_access(id,company_id,member_id,user_id,role_override)
VALUES('act_${slug}','${co}','m_${slug}','${ct}','CONTADOR');
INSERT INTO accounts(id,company_id,code,name,type,nature,level,is_affectable,sat_group_code) VALUES
('px${slug}','${co}','106.01','Devengo','ACTIVO','DEUDORA',2,true,'106.01'),
('pv${slug}','${co}','401.01','Fletes','INGRESOS','ACREEDORA',2,true,'401.01');
INSERT INTO business_segments(id,company_id,code,name,is_active) VALUES('s${slug}','${co}','AIR','Aéreo',true);
COMMIT;`);
assert.equal(ok(await rpc("lc_set_enabled",{p_enabled:true})),true);
const issue=async()=>ok(await rpc("lc_issue_code",{}));
const connect=(code,cutoff=cut)=>edge("connect",{code,cutoff});
ok(await connect(await issue()),"Conexión");
assert.equal(ok(await edge("status")).link.company,co);
const ship=randomUUID(),customer=randomUUID(),early=randomUUID(),retry=randomUUID(),lost=randomUUID();
const rows=[[early,"Fecha de devengo",125],[retry,"Revisión de monto",240],[lost,"Servicio aéreo",315]];
lc(`BEGIN; SET LOCAL ROLE postgres;
INSERT INTO clientes(id,organization_id,nombre,email) VALUES('${customer}','${org}','Cliente de prueba','wf@example.test');
INSERT INTO embarques(id,organization_id,cliente_id,expediente,modo,tipo,estado,tipo_carga)
VALUES('${ship}','${org}','${customer}','ELIMP00895','Aéreo','Importación','En Tránsito','Carga General');
${rows.map(([id,name,m])=>`INSERT INTO conceptos_venta(id,organization_id,embarque_id,descripcion,cantidad,precio_unitario,total,moneda,created_at)
VALUES('${id}','${org}','${ship}','${name}',1,${m},${m},'MXN','${day}T12:00:00-06:00');`).join("\n")}
COMMIT;`);
assert.equal((await edge("sync")).status,409);
const seed=ok(await edge("seed"));
console.log("Pausa e históricos",seed.count,"movimientos",count(),"pólizas");
ok(await edge("resume"));
const closing = (metric) => edge("reconciliation", { period: "2026-11-30", metric }).then(r => ok(r));
assert.equal((await closing()).originPending, 3);
assert.equal((await closing("origin")).length, 3);
assert.equal((await closing("exceptions")).length, 0);
console.log("Primera entrega",await sync());
assert.equal((await closing()).originPending, 0);
assert.equal((await closing("origin")).length, 0);
  verified("H04");
assert.equal((await closing("exceptions")).length, 3);
const e=await evt(early);
assert.equal(e.status,"pending");assert.equal(e.data.date,day);assert.equal(count(),0);
const keys=[["role:accrual_income","px"+slug],["role:revenue","pv"+slug],["mode:Aéreo",null,"s"+slug]];
if(e.data.category) keys.push(["category:accrual_income:"+e.data.category,"pv"+slug]);
const mappings=keys.map(([key,account_id,segment_id])=>({company_id:co,key,account_id,segment_id:segment_id??null}));
ok(await request("lp","/rest/v1/lc_mappings",mappings,t.access_token),"Equivalencias");
const cat=ok(await edge("catalogs"));
const accounts=cat.accounts.map(x=>({...x,companyId:co,isAffectable:true,type:x.id==="px"+slug?"ACTIVO":"INGRESOS",nature:x.id==="px"+slug?"DEUDORA":"ACREEDORA"}));
const ctx={companyId:co,accounts,parties:[],mappings:cat.mappings.map(x=>({...x,company_id:co})),segments:cat.segments.map(x=>({...x,companyId:co,isActive:true})),locked:false};
const review=async(p,date)=>{const plan=buildLibreCargaProposal(p,{...ctx,options:{date}});
 return rpc("lc_review",{p_event:p.id,p_action:"approve",p_reason:"Revisión workflow",p_poliza:plan.poliza,p_movements:plan.movements,p_cfdi:plan.cfdi},t);};
const close=async(period,metric)=>ok(await edge("reconciliation",{period,metric,page:0}));
assert.throws(()=>buildLibreCargaProposal(e,{...ctx,options:{date:"2026-11-02"}}),/anterior/i);
const correct=buildLibreCargaProposal(e,{...ctx,options:{date:day}});
const earlier=await rpc("lc_review",{p_event:e.id,p_action:"approve",p_reason:"Fecha de prueba",
 p_poliza:{...correct.poliza,fecha:"2026-11-02"},p_movements:correct.movements,p_cfdi:correct.cfdi},t);
assert.equal(earlier.data.message,"LC_DATE_MISMATCH");
execFileSync("node",[fileURLToPath(new URL("./fecha-interfaz.mjs",import.meta.url)),slug],{stdio:"inherit",windowsHide:true});
assert.equal(count(),0);
ok(await review(e,day),"Devengo en fecha de origen");
console.log("FIN-04 la interfaz, el motor y el servidor impiden anticipar el devengo del 24 al 2.");
const r=await evt(retry);
ok(await rpc("lc_review",{p_event:r.id,p_action:"reject",p_reason:"Revisar dato contra expediente",p_poliza:null,p_movements:null},t));
await sync();
assert.equal(ok(await edge("status")).events.find(v=>v.id===r.id).status,"rejected");
assert.equal((await close("2026-11-30","exceptions")).some(x=>x.event_id===r.id),true);
ok(await edge("retry",{id:r.id})); await sync();
const newR=await evt(retry);
assert.notEqual(newR.id,r.id);
const [first,again]=await Promise.all([review(newR,day),review(newR,day)]);
const approved=ok(first,"Aprobación repetida"); assert.equal(approved.poliza_id,ok(again).poliza_id);
await sync();
const ex=await close("2026-11-30","exceptions");
assert.equal(ex.some(x=>x.event_id===r.id),false);
assert.equal((await close("2026-12-31","exceptions")).some(x=>x.event_id===r.id),false);
const history=ok(await edge("status")).events.filter(v=>v.source===retry);
assert.deepEqual(history.map(v=>v.status).sort(),["approved","rejected"]);
assert.equal(count(),2);
console.log("CIE-01 decisión histórica conservada, excepción resuelta en los dos cierres y una sola aprobación.");
const l=await evt(lost);
ok(await review(l,day),"Devengo original");await sync();
ok(await edge("revoke"));assert.equal((await edge("sync")).status,409);
const reissue=await issue();
const wrong=await connect(reissue,"2026-12-01");
console.log("Reconexión con el corte del mes actual",wrong.status,wrong.data.error,"estado",ok(await edge("status")).link.state);
assert.equal(wrong.status,409);
assert.equal(wrong.data.error,'LC_CUTOFF_MISMATCH');
assert.equal(ok(await edge("status")).link.state,'revoked');
assert.equal(ok(await edge("status")).link.cutoff,cut);
ok(await connect(reissue),"Corte original");
console.log("Recuperación",ok(await edge("status")).link.state);
ok(await edge("resume"));await sync();
assert.equal(count(),3);
assert.equal(lp(`SELECT count(*) FROM (SELECT p.id FROM polizas p JOIN poliza_movements m ON m.poliza_id=p.id WHERE p.company_id='${co}' GROUP BY p.id HAVING sum(m.cargo)<>sum(m.abono)) s`),"0");
try {
 if(process.argv.includes("--integridad")){
   const {verifyJournal}=await import("../regresion17/http.mjs");
   await verifyJournal({slug,co,evt,lost,request,t,count,edge,ok,lp,close,sync,review,l,day});
 }
} finally {
 ok(await edge("pause"));
 console.log("Finalizado en pausa");
}
