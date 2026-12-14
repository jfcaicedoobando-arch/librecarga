import assert from "node:assert/strict";
import { call, fixture } from "./local-fixtures.mjs";
import { sql } from "./local-docker.mjs";
const company=fixture.company;
export function seedAccounts() {
  sql("lp","INSERT INTO public.accounts(id,company_id,code,name,type,nature,level,sat_group_code) VALUES " +
    "('pc_cta_cxc','pc_empresa_a','105.01','Clientes prueba','ACTIVO','DEUDORA',2,'105.01')," +
    "('pc_cta_venta','pc_empresa_a','401.01','Ingresos prueba','INGRESOS','ACREEDORA',2,'401.01') ON CONFLICT(id) DO NOTHING;");
}
export async function reviewFixture({event,shipment,owner,contador,ok,rpc,edge}) {
  const [year,month] = event.data.date.split("-").map(Number);
  const period = closed => call("lp","/rest/v1/period_locks?on_conflict=company_id,ejercicio,periodo",{
    method:"POST",token:owner,headers:{Prefer:"resolution=merge-duplicates,return=representation"},
    body:{company_id:company,ejercicio:year,periodo:month,is_locked:closed,notes:"Control local de integración"},
  });
  const move=(accountId,cargo,abono)=>({accountId,cargo,abono,concepto:"Devengo de prueba",referencia:"Puente aislado",shipmentId:shipment});
  const review=(date=event.data.date)=>rpc("lc_review",{
    p_company:company,p_event:event.id,p_action:"approve",p_reason:"Control contable local",
    p_poliza:{fecha:date,tipo:"DIARIO",concepto:"Devengo de prueba"},
    p_movements:[move("pc_cta_cxc",125,0),move("pc_cta_venta",0,125)],
  },contador);
  if(event.status!=="approved"){
    const before=await review("2026-10-31"); assert.match(before.data.message,/LC_PERIOD_LOCKED/);
    console.log("Corte: se rechazó contabilizar en una fecha previa al vínculo.");
    const locked=await period(true);assert.ok([200,201].includes(locked.status),"Cierre: "+JSON.stringify(locked.data));
    try {
      const blocked=await review();assert.match(blocked.data.message,/LC_PERIOD_LOCKED/);
      assert.equal(sql("lp","SELECT count(*) FROM public.polizas WHERE company_id='"+company+"' AND system_job_key='LIBRECARGA:"+event.id+"'"),"0");
    } finally {
      const opened=await period(false);assert.ok([200,201].includes(opened.status),"Reapertura: "+JSON.stringify(opened.data));
    }
    console.log("Periodo cerrado: aprobación rechazada sin crear póliza.");
  }
  const count=()=>Number(sql("lp","SELECT count(*) FROM public.polizas WHERE company_id='"+company+"'"));
  const earlier=count();
  const [first,second]=await Promise.all([review(),review()]);
  const approved=ok(first,"Primera aprobación concurrente");
  assert.equal(ok(second,"Segunda aprobación concurrente").poliza_id,approved.poliza_id);
  assert.equal(count(),earlier+(event.status==="approved"?0:1));
  assert.equal(approved.status,"approved");assert.ok(approved.poliza_id);
  const balances=sql("lp","SELECT json_build_array(count(*),sum(cargo),sum(abono)) FROM public.poliza_movements WHERE poliza_id='"+approved.poliza_id+"'");
  assert.deepEqual(JSON.parse(balances),[2,125,125]);
  assert.equal(ok(await review(),"Reintento de aprobación").poliza_id,approved.poliza_id);
  ok(await edge("sync"),"Recoger acuse contable");
  const final=ok(await edge("status"),"Estado final").events.find(x=>x.id===event.id);
  assert.equal(final.status,"approved");assert.equal(final.poliza_id,approved.poliza_id);
  assert.equal(count(),earlier+(event.status==="approved"?0:1));
  console.log("Dos aprobaciones concurrentes y un reintento conservaron la misma póliza y el acuse en LC.",approved.poliza_id);
}
