import assert from "node:assert/strict";
import { login, call, fixture } from "./local-fixtures.mjs";
import { sql } from "./local-docker.mjs";
const {otherOrg:org,otherCompany:company,rfc}=fixture;
const [owner,admin,accountant]=await Promise.all([login("lp","lp-owner-b"),login("lc","lc-admin-b"),login("lp","lp-contador")]);
const edge=(action,extra={})=>call("lc","/functions/v1/librepaq-sync",{method:"POST",token:admin.access_token,body:{action,org,...extra}});
const codeFor=(company,token)=>call("lp","/rest/v1/rpc/lc_issue_code",{method:"POST",token,body:{p_company:company}});
const denied=await codeFor(fixture.company,accountant.access_token);
assert.ok(denied.status>=400);assert.match(denied.data.message,/LC_FORBIDDEN/);
let state=await edge("status");assert.equal(state.status,200);
if(state.data.link?.company && state.data.link.state!=="revoked") assert.equal((await edge("revoke")).status,200);
const toggle=enabled=>call("lp","/rest/v1/rpc/lc_set_enabled",{
  method:"POST",token:owner.access_token,body:{p_company:company,p_enabled:enabled},
});
assert.equal((await toggle(true)).data,true);
const stale=await codeFor(company,owner.access_token);
assert.equal(stale.status,200);
assert.equal((await toggle(false)).data,false);
assert.equal(sql("lp","SELECT count(*) FROM lc_codes WHERE company_id='"+company+"'"),"0");
assert.match((await codeFor(company,owner.access_token)).data.message,/LC_DISABLED/);
assert.equal((await toggle(true)).data,true);
const code=await codeFor(company,owner.access_token);assert.equal(code.status,200);
const invalid=await edge("connect",{code:code.data,cutoff:"2026-02-31"});assert.equal(invalid.status,422);
const changeRfc=(v)=>sql("lp","UPDATE public.companies SET rfc='"+v+"' WHERE id='"+company+"'");
changeRfc("PCM010101AA1");
try {
  const mismatch=await edge("connect",{code:code.data,cutoff:"2026-11-01"});
  assert.ok(mismatch.status>=400,"RFC distinto impide vincular");
  assert.equal(sql("lp","SELECT count(*) FROM public.lc_links WHERE company_id='"+company+"' AND active"),"0");
} finally { changeRfc(rfc); }
const linked=await edge("connect",{code:code.data,cutoff:"2026-11-01"});
assert.equal(linked.status,200,JSON.stringify(linked.data));
assert.equal((await edge("resume")).status,200);
// Desactivar desde LibrePaq invalida la credencial y no reactiva la conexión con el mismo código.
const credential=sql("lc","SELECT credential FROM lp_connections WHERE org='"+org+"'");
const catalogs=()=>call("lp","/functions/v1/librecarga/v1/catalogs",{token:credential});
assert.equal((await catalogs()).status,200);
assert.equal((await toggle(false)).data,false);
assert.equal((await catalogs()).status,403);
assert.equal((await edge("sync")).status,409);
assert.equal(sql("lc","SELECT credential IS NULL AND state='revoked' FROM lp_connections WHERE org='"+org+"'"),"t");
assert.equal(sql("lp","SELECT active FROM lc_links WHERE company_id='"+fixture.company+"'"),"t");
assert.equal((await toggle(true)).data,true);
assert.equal((await catalogs()).status,403);
const receipt=()=>call("lp","/functions/v1/librecarga/v1/connections",{token:credential});
assert.equal((await receipt()).status,403);
sql("lc",`UPDATE public.lp_connections SET conciliacion_2027=true WHERE org='${org}'`);
const fresh=await codeFor(company,owner.access_token);
assert.equal((await edge("connect",{code:fresh.data,cutoff:"2026-11-01"})).status,200);
// Reproduce la pérdida del acuse después de que el receptor consumió el código.
const pausedEmpty=()=>sql("lc",`SELECT state='paused' AND recovery_id IS NULL AND requested_cutoff IS NULL
  AND NOT EXISTS(SELECT FROM lp_outbox WHERE org='${org}') FROM lp_connections WHERE org='${org}'`);
assert.equal(pausedEmpty(),"t");
sql("lc",`UPDATE public.lp_connections SET state='connecting',requested_cutoff=cutoff,recovery_id=gen_random_uuid()
  WHERE org='${org}' AND state='paused'`);
const retry={recoverReceipt:true,cutoff:"2026-11-01"};
assert.equal((await edge("connect",{...retry,cutoff:"2026-10-01"})).status,409);
assert.equal((await edge("connect",retry)).status,200);
assert.equal(pausedEmpty(),"t");
assert.equal((await edge("connect",retry)).status,409);
assert.equal((await edge("history-preview",{month:retry.cutoff})).status,200);
assert.equal(pausedEmpty(),"t");
sql("lc",`UPDATE public.lp_connections SET conciliacion_2027=false WHERE org='${org}'`);
assert.equal((await edge("resume")).status,200);
const revoke=await edge("revoke");assert.equal(revoke.status,200);assert.equal(revoke.data.state,"revoked");
assert.equal((await edge("sync")).status,409);
assert.equal(sql("lc","SELECT credential IS NULL FROM public.lp_connections WHERE org='"+org+"'"),"t");
assert.equal(sql("lp","SELECT active FROM public.lc_links WHERE company_id='"+company+"'"),"f");
assert.equal((await toggle(false)).data,false);
console.log("Contador sin facultad de vincular; corte imposible y RFC incompatible rechazados; revocación dejó ambos extremos inactivos.");
