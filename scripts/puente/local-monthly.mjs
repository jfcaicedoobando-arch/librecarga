/** Requiere la muestra histórica proyectada por local-history-http.mjs. */
import assert from "node:assert/strict";
import { call, login, address } from "./local-fixtures.mjs";
import { sql } from "./local-docker.mjs";
import { checkNetwork } from "./browser/apps.mjs";

checkNetwork();
for (const target of ["lc","lp"]) {
  assert.equal(await (await fetch(address(target)+"/health",{redirect:"error"})).text(),"puente-local-"+target);
  assert.equal(sql(target,"SHOW cron.launch_active_jobs"),"off");
}
const [org,company] = sql("lc",
  "SELECT org,company FROM lp_connections WHERE company LIKE 'hist_%' AND state='paused' ORDER BY modified_at DESC LIMIT 1"
).split("|");
assert.match(org,/^[a-f0-9-]{36}$/);
assert.equal(company,"hist_"+org.slice(0,12));
const account = await login("lc","lc-"+company);
const accountant = await login("lp","lp-"+company);
const unrelated = await login("lp","lp-owner-b");
const request = (action, extra={}) => call("lc","/functions/v1/librepaq-sync",{
  method:"POST",token:account.access_token,body:{action,org,...extra},
});
async function ok(promise) {
  const response = await promise;
  assert.equal(response.status,200,JSON.stringify(response.data?.error || response.data?.message));
  return response.data;
}
const report = (period,session=accountant) => call("lp","/rest/v1/rpc/lc_monthly_close",{
  method:"POST",token:session.access_token,body:{p_company:company,p_period:period},
});
const rows = () => Number(sql("lp",`SELECT count(*) FROM lc_monthly_snapshots WHERE company_id='${company}'`));
const fingerprint = () => [
  sql("lc",`SELECT md5(string_agg(q::text,'' ORDER BY id)) FROM lp_outbox q WHERE org='${org}'`),
  sql("lp",`SELECT md5(string_agg(q::text,'' ORDER BY id)) FROM lc_proposals q WHERE company_id='${company}'`),
  sql("lp",`SELECT md5(string_agg(p::text||m::text,'' ORDER BY p.id,m.id)) FROM polizas p
    JOIN poliza_movements m ON m.poliza_id=p.id WHERE p.company_id='${company}'`),
];
const today = new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City"}).format(new Date());
const initial = fingerprint();
const linked = Number(sql("lp",`SELECT count(*) FROM lc_proposals
  WHERE company_id='${company}' AND kind='sale' AND status='linked'`));
assert.ok(linked>0,"La muestra debe incluir pólizas ya vinculadas");
assert.equal(rows(),0);
assert.ok((await report("2026-01-31",unrelated)).status>=400);
assert.equal((await request("share-close",{period:"2026-01-31"})).status,409);
await ok(request("resume",{cutoff:"2026-01-01",historyMonth:null}));
let matched=0, unavailable=0;
try {
  for (let month=1;month<=12;month++) {
    const last = new Date(Date.UTC(2026,month,0)).toISOString().slice(0,10);
    const period = last>today ? today : last;
    assert.equal(Number(period.slice(5,7)),month);
    const live = await ok(request("reconciliation",{period,monthly:true}));
    const prior = await ok(request("reconciliation",{period}));
    assert.deepEqual(live.actual,prior.actual);
    assert.deepEqual(live.expected,prior.expected);
    const info = live.closing;
    assert.equal(info.covered+info.incomplete+live.originPending,info.sources);
    assert.equal((await ok(report(period))).origin,null);
    assert.equal(rows(),month-1);
    await ok(request("share-close",{period}));
    const read = await ok(report(period));
    assert.deepEqual(read.origin.expected,live.expected);
    assert.equal(read.origin.stale,false);
    assert.deepEqual(read.actual,live.actual);
    assert.equal(rows(),month);
    for (const key of ["cxc","cxp","banks","revenue","costs"]) {
      const expected = live.expected[key], actual = live.actual[key];
      assert.equal(read.difference[key],expected == null || actual == null || read.coverage.unmapped.includes(key)
        ? null : (Math.round(expected*100)-Math.round(actual*100))/100);
    }
    const aux = await ok(request("closing-detail",{period,metric:"revenue",page:0}));
    for (const row of aux.rows) {
      if (row.status==="linked") assert.ok(row.ledger?.amount != null,
        "Debe encontrarse la póliza vinculada en su periodo fiscal "+period);
      if (row.ledger?.amount != null) {
        assert.ok(row.ledger.polizas.length);
        matched++;
      } else unavailable++;
    }
    console.log(period, info.sources, "fuentes,", info.covered, "confirmadas, estado validado en ambos ERP");
  }
  assert.deepEqual(fingerprint(),initial);
  assert.equal(rows(),12);
  assert.equal(matched,linked,"Cada venta vinculada debe aparecer en su mes");
  assert.equal(matched+unavailable,12);
  console.log({matched,unavailable,monthlySnapshots:12,unchanged:true});
} finally {
  await ok(request("pause"));
}
