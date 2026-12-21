// Run with node scripts/puente/year-http.mjs in the local Docker bridge.
// Independent synthetic companies. Does not alter the gateway, cron, views or existing users.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { call, login } from "./local-fixtures.mjs";
import { sql } from "./local-docker.mjs";
import { makePair, months } from "./year-http-data.mjs";
import { balances, receipts, snapshot } from "./year-http-controls.mjs";

const api = (p, path, body) => call("lp", "/functions/v1/librecarga/v1/" + path,
  { token:p.integration, method:body ? "POST" : "GET", body });

async function deliver(p) {
  let n = 0;
  for (let i=0; i<12; i++) {
    const r = await p.check("sync");
    assert.equal(r.failed,0,"Sincronización sin errores técnicos");
    n += r.delivered;
    if (!r.delivered) return n;
  }
  assert.fail("La cola no terminó");
}

async function approve(p, e, day = e.day) {
  const cash = e.kind === "receipt", cancelled = e.state === "cancelled";
  const lines = [
    {accountId:p.company + (cash ? "bank" : "deferred"),cargo:e.amount,abono:0},
    {accountId:p.company + (cash ? "ar" : "revenue"),cargo:0,abono:e.amount,
      ...(cash ? {} : {shipmentId:p.ship,businessSegmentId:p.company+"air"})},
  ];
  const body = {p_company:p.company,p_event:e.id,p_action:"approve",p_reason:"Prueba anual sintética",
    p_poliza:{fecha:day,tipo:cash ? "INGRESO" : "DIARIO",concepto:e.ref},p_movements:cancelled ? [] : lines};
  const post = () => call("lp","/rest/v1/rpc/lc_review",{method:"POST",token:p.owner,body});
  if (!p.checkedLock) {
    const closed = await call("lp","/rest/v1/period_locks",{
      method:"POST",token:p.owner,body:{company_id:p.company,ejercicio:2026,periodo:1,is_locked:true},
    });
    assert.equal(closed.status,201,closed.data?.message);
    const rejected = await post();
    assert.equal(rejected.data.message,"LC_PERIOD_LOCKED");
    const opened = await call("lp","/rest/v1/period_locks?company_id=eq."+p.company+"&ejercicio=eq.2026&periodo=eq.1",
      {method:"PATCH",token:p.owner,body:{is_locked:false}});
    assert.equal(opened.status,204);
    p.checkedLock = true;
  }
  const [first,again] = await Promise.all([post(),post()]);
  for (const r of [first,again]) {
    assert.equal(r.status,200,e.kind + " " + (r.data?.message ?? r.status));
    assert.equal(r.data.status,"approved");
    assert.ok(r.data.poliza_id);
  }
  assert.equal(first.data.poliza_id,again.data.poliza_id);
}

async function loadPeriod(p, m) {
  const month = m?.month;
  const state = {historyMonth:p.previous,cutoff:p.cutoff};
  const expected = m ? (m.collected ? 5 : 3) : 46;
  if (m) {
    const preview = await p.check("history-preview",{month});
    assert.equal(preview.total,expected);
    assert.deepEqual(await p.check("seed-month",{month,...state}),preview);
    p.previous = month;
    assert.equal((await p.edge("resume")).status,409);
  } else assert.equal((await p.check("seed",state)).count,expected);

  const resume = m ? {historyMonth:month,cutoff:p.cutoff} : {};
  const recovering = !p.interrupted;
  if (recovering) {
    assert.equal((await p.edge("sync")).status,409);
    // Entrega HTTP real de una fila aún no confirmada. El remitente no recibe
    // el acuse y reanuda normalmente con el mismo UUID y la misma versión.
    const row = JSON.parse(sql("lc",`UPDATE lp_outbox SET payload=lp_source(org,kind,source,'2026-01-01')
      WHERE org='${p.org}' AND source='${p.rows[0].item}' AND status='queued'
      RETURNING json_build_object('id',id,'kind',kind,'org',org,'source',source,'version',version,'data',payload)`));
    assert.equal((await api(p,"events",row)).status,200);
    assert.equal((await api(p,"events",row)).data.id,row.id);
    assert.equal(p.count(),1);
    assert.equal(sql("lc",`SELECT status FROM lp_outbox WHERE org='${p.org}' AND id='${row.id}'`),"queued");
    p.interrupted = row.id;
  }
  await p.check("resume",resume);
  assert.equal(await deliver(p),expected - Number(recovering)); // El cursor recupera primero el acuse perdido.
  const current = snapshot(p);
  assert.equal(current.journals,p.journals,"La recepción no puede crear asientos");
  const active = current.events.filter(e => !p.reviewed.has(e.id)).sort((a,b) => a.day.localeCompare(b.day) || a.kind.localeCompare(b.kind));
  assert.equal(active.length,expected);
  for (const e of active) {
    if (m) assert.equal(e.day.slice(0,7),month.slice(0,7),"Una entrega escapó de su mes");
    if (["sale","purchase"].includes(e.kind)) {
      assert.equal(e.status,"linked");
      p.docsReady.add(e.source);
    } else if (e.kind === "rep") {
      assert.equal(e.status,"blocked");
    } else {
      assert.ok(["accrual_income","receipt"].includes(e.kind));
      if (e.kind === "receipt") {
        const n = Number(e.day.slice(5,7));
        assert.ok(p.docsReady.has(p.docs.find(d => d.sale && d.n === n-1).id));
      }
      assert.equal(e.status,"pending");
      await approve(p,e);
      p.journals++;
    }
    p.reviewed.add(e.id);
  }
  assert.equal((await p.check("sync")).failed,0);
  await p.check("pause");
  console.log(p.label,month || "2026",active.length,"eventos",p.journals,"pólizas acumuladas");
}

async function run(p,monthly) {
  p.owner = (await login("lp","lp-" + p.company)).access_token;
  p.integration = sql("lc",`SELECT credential FROM lp_connections WHERE org='${p.org}' AND state='paused'`);
  assert.ok(p.integration?.length === 64);
  p.reviewed = new Set();
  p.docsReady = new Set();
  p.previous = null;
  p.journals = 24;
  const base = snapshot(p);
  assert.equal(base.journals,24);
  assert.equal(base.events.length,0);
  if (monthly) {
    for (const m of months) await loadPeriod(p,m);
    await p.check("seed",{cutoff:p.cutoff,historyMonth:p.previous});
  } else await loadPeriod(p);
  const full = snapshot(p);
  assert.equal(full.events.length,46);
  assert.equal(full.journals,41);
  assert.equal(full.lines.length,106);
  assert.equal(full.events.filter(e => e.status === "blocked" && e.kind === "rep").length,5);
  assert.equal(full.events.filter(e => e.status === "approved").length,17);
  assert.equal(full.events.filter(e => e.status === "linked").length,24);
  assert.equal(full.events.find(e => e.source === p.rows[0].item).id,p.interrupted);
  receipts(p,full);
  return full;
}

// Actualizaciones posteriores sobre el devengo original de enero. Su fecha
// histórica no cambia. Febrero registra la corrección, marzo retira el saldo.
async function corrections(p) {
  await p.check("resume");
  const item = p.rows[0].item;
  let prior = snapshot(p).events.find(e => e.source === item).poliza_id;
  for (const [version,day,value] of [[2,"2026-02-06",72],[3,"2026-03-06",0]]) {
    sql("lc",`BEGIN; SET LOCAL ROLE postgres;
      UPDATE conceptos_venta SET ${value ? "precio_unitario=72,total=72" : "deleted_at='2026-03-06T15:00:00Z'"}
        WHERE organization_id='${p.org}' AND id='${item}'; COMMIT;`);
    assert.equal(await deliver(p),1);
    const current = snapshot(p);
    assert.equal(current.journals,p.journals);
    const e = current.events.find(row => row.source === item && row.revision === version);
    assert.ok(e && e.status === "pending");
    assert.equal(e.previous_poliza_id,prior);
    assert.equal(e.state,value ? "active" : "cancelled");
    if (value) assert.equal(e.amount,value);
    await approve(p,e,day);
    p.journals += value ? 2 : 1;
    await deliver(p);
    const checked = snapshot(p);
    assert.equal(checked.journals,p.journals);
    assert.ok(checked.lines.some(l => l.rev === prior && l.day === day));
    prior = checked.events.find(r => r.id === e.id).poliza_id;
    const result = await api(p,"events/" + e.id);
    assert.equal(result.data.poliza_id,prior);
  }
  const state = snapshot(p);
  assert.equal(state.entries.length,48);
  assert.equal(state.journals,44);
  assert.equal(state.lines.length,112);
  const totals = months.map(m => state.lines.filter(l => l.acct === "deferred" && l.day <= m.end).reduce((s,l) => s + l.dr - l.cr,0));
  assert.deepEqual(totals,months.map(m => (m.n - 1)*40 + m.n*(m.n+1)/2 - 1 + (m.n===1 ? 41 : m.n===2 ? 72 : 0)));
  return state;
}

async function replay(p,state) {
  const original = receipts(p,state);
  const repeated = original.rows.filter(r => r.status === "approved" || r.status === "linked");
  for (let round=0; round<10; round++) {
    await p.check("pause");
    assert.equal((await p.edge("sync")).status,409);
    await p.check("seed");
    await p.check("resume");
    assert.equal((await p.check("sync")).delivered,0,"Una semilla idéntica creó versiones nuevas");
    const r = repeated[round];
    const event = {id:r.id,org:p.org,source:r.source,kind:r.kind,version:r.version,data:r.data};
    const ack = await api(p,"events",event);
    assert.equal(ack.status,200,r.kind+" acuse repetido");
    assert.equal(ack.data.id,r.id);
    assert.equal(ack.data.poliza_id,r.poliza_id);
    assert.equal(ack.data.status,r.status);
    const after = snapshot(p);
    assert.equal(after.fingerprint,state.fingerprint,"Cambió el diario o la bandeja al repetir");
    assert.equal(receipts(p,after).fingerprint,original.fingerprint,"Cambió una entrega al repetir");
    if ((round+1)%5 === 0) console.log(p.label,round+1,"repeticiones estables");
  }
}

async function recover(p,state,other) {
  const old = p.integration;
  const any = state.events[0];
  assert.equal((await api(other,"events/"+any.id)).status,404);
  const denied = await call("lp","/rest/v1/rpc/lc_review",{method:"POST",token:other.owner,
    body:{p_company:p.company,p_event:any.id,p_action:"approve",p_reason:"Aislamiento",p_poliza:{},p_movements:[]}});
  assert.equal(denied.data.message,"LC_FORBIDDEN");
  await p.check("revoke");
  assert.equal((await api(p,"events/"+any.id)).status,403);
  await p.check("connect",{code:await p.rpc("lc_issue_code"),cutoff:p.cutoff});
  await p.check("seed");
  await p.check("resume");
  p.integration = sql("lc",`SELECT credential FROM lp_connections WHERE org='${p.org}' AND state='active'`);
  assert.ok(p.integration && p.integration !== old);
  // Revincular retira los cinco pendientes de REP y solicita una versión
  // fresca por pago. Las decisiones definitivas conservan su acuse original.
  const pending = state.events.filter(e => e.status === "blocked");
  assert.equal(await deliver(p),pending.length);
  const after = snapshot(p);
  assert.equal(after.events.length,state.events.length+pending.length);
  assert.deepEqual(after.lines,state.lines);
  const byId = new Map(after.events.map(e => [e.id,e]));
  for (const prior of state.events) {
    if (prior.status !== "blocked") {
      assert.deepEqual(byId.get(prior.id),prior);
      continue;
    }
    assert.equal(prior.kind,"rep");
    assert.equal(byId.get(prior.id).status,"superseded");
    const active = after.events.filter(e => e.kind === prior.kind && e.source === prior.source && e.status === "blocked");
    assert.equal(active.length,1);
    assert.equal(active[0].digest,prior.digest);
    assert.ok(active[0].version > prior.version);
  }
  receipts(p,after);
  console.log(p.label,"revinculación",pending.length,"REP renovados sin nueva póliza");

  // Sonda aislada de API, fuera del conjunto conciliado del ejercicio.
  const data = {date:"2026-12-10",state:"pending",currency:"MXN",amount:1,rate:1,issue:"Control de orden"};
  const current = {org:p.org,kind:"rep",id:randomUUID(),source:randomUUID(),version:2,data};
  assert.equal((await api(p,"events",current)).data.status,"blocked");
  const earlier = {...current,id:randomUUID(),version:1};
  assert.equal((await api(p,"events",earlier)).data.status,"superseded");
  assert.equal((await api(p,"events/"+current.id)).data.status,"blocked");
  assert.equal((await api(p,"events",{...current,data:{...data,amount:2}})).status,409);
  assert.equal(sql("lp",`SELECT count(*) FROM polizas WHERE company_id='${p.company}'`),String(state.journals));
}
const pair = [await makePair("mensual"),await makePair("anual")];
const [monthly,annual] = await Promise.all(pair.map((p,i) => run(p,i===0)));
assert.deepEqual(monthly.entries,annual.entries);
assert.deepEqual(monthly.ledger,annual.ledger);
console.log("Iguales las claves y las partidas previas a las correcciones");
const [a,b] = await Promise.all(pair.map(corrections));
assert.deepEqual(a.entries,b.entries);
assert.deepEqual(a.ledger,b.ledger);
console.log("Corrección y baja de enero en febrero y marzo, sin alterar saldos anteriores");
const [left,right] = await Promise.all(pair.map(balances));
assert.deepEqual(left,right);
console.log(JSON.stringify(left));
await Promise.all([replay(pair[0],a),replay(pair[1],b)]);
await recover(pair[0],a,pair[1]);
await recover(pair[1],b,pair[0]);
console.log("Aislamiento, reconexión y versiones fuera de orden verificados");
console.log(JSON.stringify({
  scenario:"year-http-synthetic",passed:true,calendar:2026,comparisonsPerPair:left.length*5,
  baselineJournals:24,eventsBeforeReconnect:a.events.length,approved:a.events.filter(e => e.status === "approved").length,
  linked:a.events.filter(e => e.status === "linked").length,blockedRep:5,journals:a.journals,lines:a.lines.length,
  retriesPerPair:10,pairedCompanies:pair.map(p => p.company),
}));
