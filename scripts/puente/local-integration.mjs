import assert from "node:assert/strict";
import { call, login, fixture } from "./local-fixtures.mjs";
import { docker, sql } from "./local-docker.mjs";
import { reviewFixture, seedAccounts } from "./local-review.mjs";
import { verifyCorrection } from "./local-correction.mjs";
import { legacyProducer, verifyLegacy } from "./local-legacy-accrual.mjs";

const {org,company,rfc} = fixture;
const cutoff = "2026-11-01";
function ok(res, label) {
  if (res.status !== 200) {
    const msg = res.data?.message || res.data?.error || ("HTTP " + res.status);
    throw new Error(label + ": " + res.status + " " + String(msg).slice(0,220));
  }
  return res.data;
}
const [a, o, co, b, secondAdmin] = await Promise.all([login("lc","lc-admin"),login("lp","lp-owner"),login("lp","lp-contador"),login("lp","lp-owner-b"),login("lc","lc-admin-b")]);
const edge = async(action, extra={})=>call("lc","/functions/v1/librepaq-sync",{method:"POST",token:a.access_token,body:{org,action,...extra}});
const rpc = (name,body,token=o.access_token)=>call("lp","/rest/v1/rpc/"+name,{method:"POST",body,token});
const visible = (token)=>call("lp","/rest/v1/companies?select=id,rfc&id=in.(pc_empresa_a,pc_empresa_b)",{token});
assert.deepEqual(ok(await visible(o.access_token),"Empresas del socio").map(x=>x.id),[company]);
assert.deepEqual(ok(await visible(b.access_token),"Empresas del segundo socio").map(x=>x.id),[fixture.otherCompany]);
console.log("Auth y RLS de dos empresas con RFC compartido.");
let state = ok(await edge("status"),"Estado LC");
if (!state.link || state.link.state==="revoked") {
  const settings = { p_company: company, p_enabled: true };
  const forbidden = await rpc("lc_set_enabled", settings, co.access_token);
  assert.match(forbidden.data.message, /LC_FORBIDDEN/);
  const foreign = await rpc("lc_set_enabled", settings, b.access_token);
  assert.match(foreign.data.message, /LC_FORBIDDEN/);
  const before = await rpc("lc_issue_code", { p_company: company });
  assert.match(before.data.message, /LC_DISABLED/);
  assert.equal(ok(await rpc("lc_set_enabled", settings), "Activación por propietario"), true);
  assert.equal(sql("lp", "SELECT librecarga_enabled FROM companies WHERE id='" + fixture.otherCompany + "'"), "f");
  const code = ok(await rpc("lc_issue_code",{p_company:company}),"Código de propietario LP");
  const result = ok(await edge("connect",{code,cutoff}),"Vinculación LC → LP");
  assert.equal(result.company,company); state=ok(await edge("status"),"Releer conexión");
}
assert.equal(state.link.rfc,rfc); assert.equal(state.link.company,company);
const other = ok(await call("lc","/functions/v1/librepaq-sync",{method:"POST",token:secondAdmin.access_token,body:{org:fixture.otherOrg,action:"status"}}),"Estado de segunda organización");
assert.ok(other.link===null || other.link.state==="revoked"); assert.equal(other.total,0);
console.log("Conexión fiscal persistida en ambos proyectos.");
const shipment="83380000-0000-4000-8000-000000000141";
seedAccounts(shipment);
const cat = ok(await edge("catalogs"),"Catálogos LP");
assert.ok(cat.accounts.some(x=>x.id==="pc_cta_cxc") && cat.accounts.some(x=>x.id==="pc_cta_venta"));
console.log("Catálogos remotos, cuentas:",cat.accounts.length);
const client="83380000-0000-4000-8000-000000000142";
const concept="83380000-0000-4000-8000-000000000143";
sql("lc", "BEGIN; SET LOCAL ROLE postgres; INSERT INTO public.clientes(id,organization_id,nombre,email) VALUES('"+client+"','"+org+"','Cliente sintético','pc@example.test') ON CONFLICT(id) DO NOTHING;" +
  "INSERT INTO public.embarques(id,organization_id,cliente_id,expediente,modo,tipo,estado,tipo_carga) VALUES('"+shipment+"','"+org+"','"+client+"','ELIMP00141','Aéreo','Importación','En Tránsito','Carga General') ON CONFLICT(id) DO NOTHING;" +
  "INSERT INTO public.conceptos_venta(id,organization_id,embarque_id,descripcion,cantidad,precio_unitario,total,moneda) VALUES('"+concept+"','"+org+"','"+shipment+"','Devengo de prueba',1,125,125,'MXN') ON CONFLICT(id) DO NOTHING;COMMIT;");
if (sql("lp","SELECT count(*) FROM public.lc_proposals WHERE company_id='"+company+"' AND source='"+concept+"'")==="0") {
  if (state.link.state!=="paused") ok(await edge("pause"),"Pausa");
  assert.equal((await edge("sync")).status,409,"La pausa impide enviar eventos");
  ok(await edge("seed"),"Histórico");
  ok(await edge("resume"),"Reanudar");
  if (process.argv.includes("--lost-ack")) {
    docker(["kill","--signal","SIGUSR2","pc-lp-gateway"]);
    const interrupted=ok(await edge("sync"),"Recepción con corte de red");
    assert.ok(interrupted.failed>=1,"El remitente detecta el acuse perdido");
    const retry=ok(await edge("status"),"Estado tras el corte").events.find(x=>x.source===concept && x.status==="retry");
    assert.ok(retry,"La fila queda disponible para reintentar");
    assert.equal(sql("lp","SELECT count(*) FROM public.lc_proposals WHERE id='"+retry.id+"'"),"1");
    ok(await edge("retry",{id:retry.id}),"Reintentar después del corte");
    console.log("Recuperación: propuesta persistida antes del corte; LC conserva el mismo evento al reintentar.");
  }
} else if (state.link.state==="paused") {
  ok(await edge("resume"),"Reanudar");
}
const dispatches = await Promise.all([edge("sync"),edge("sync")]);
for(const result of dispatches) ok(result,"Sincronización concurrente");
const proposals = async()=>ok(await call("lp","/rest/v1/lc_proposals?select=id,status,kind,source,data,poliza_id&company_id=eq."+company+"&source=eq."+concept,{token:co.access_token}),"Bandeja LP");
const rows = await proposals();
assert.equal(rows.length,1,"Se espera un devengo, recibido una sola vez");
let event=rows[0];
if (legacyProducer) {
  const id=await verifyLegacy({event,shipment,rpc,contador:co.access_token,ok,edge});
  const versions=await proposals();
  assert.equal(versions.length,2);
  assert.ok(versions.some(v=>v.id===event.id && !v.poliza_id));
  event=versions.find(v=>v.id===id);
  assert.ok(event);
}
assert.equal(event.kind,"accrual_income"); assert.equal(event.data.amount,125);
assert.equal(event.data.support,concept);
assert.equal(event.data.originalAmount-event.data.coveredAmount,125);
assert.equal(event.data.allocations[0].shipmentId,shipment);
const status = ok(await edge("status"),"Acuse LC");
assert.ok(status.events.some(x=>x.id===event.id));
console.log("Devengo 125 MXN; fuente, embarque y evento persistidos.",event.id,status.events.find(x=>x.id===event.id)?.status);
ok(await edge("sync"),"Reentrega sin cambios");
const unique=sql("lp","SELECT count(*) FROM public.lc_proposals WHERE id='"+event.id+"'");
assert.equal(unique,"1"); console.log("Dos sincronizaciones concurrentes y nuevo ciclo sin propuesta duplicada.");
await reviewFixture({event,shipment,owner:o.access_token,contador:co.access_token,ok,rpc,edge});
const period=event.data.date;
const reconciliation=ok(await edge("reconciliation",{period}),"Conciliación");
const actualLibro=JSON.parse(sql("lp","SELECT public.lc_balances('"+company+"','"+period+"') - 'accounts'"));
const esperadoLibro=JSON.parse(sql("lc","SELECT public.lp_balances('"+org+"','"+period+"')"));
assert.deepEqual(reconciliation.actual,actualLibro);
assert.deepEqual(reconciliation.expected,esperadoLibro);
for (const metric of ["exceptions","cxc","cxp","banks","revenue","costs"]) {
  const detail=ok(await edge("reconciliation",{period,metric,page:0}),"Detalle de "+metric);
  assert.ok(Array.isArray(detail),metric);
  if (metric==="cxc") {
    assert.ok(detail.some(row=>row.event_id===event.id && Number(row.amount)===125 && row.shipment==null),metric+" conserva importe y evento sin duplicar la distribución del ingreso");
  }
  if (metric==="revenue") assert.ok(detail.every(row=>row.event_id!==event.id),"El devengo aún no se ha facturado");
}
const profit=ok(await call("lp","/rest/v1/lc_profit?company_id=eq."+company+"&shipment_id=eq."+shipment,{token:co.access_token}),"Rentabilidad del embarque");
assert.ok(profit.some(row=>row.reference==="ELIMP00141" && Number(row.revenue)===125 && Number(row.profit)===125));
console.log("Comparativo HTTP al",period,"verificado contra ambos libros; seis desgloses. Ingresos LC",esperadoLibro.revenue,"y LP",actualLibro.revenue);
if (process.argv.includes("--correction")) {
  await verifyCorrection({org,company,concept,shipment,period,admin:a.access_token,contador:co.access_token,edge,rpc,ok,initial:event.id});
}
