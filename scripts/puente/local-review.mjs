import assert from "node:assert/strict";
import { call, fixture } from "./local-fixtures.mjs";
import { sql } from "./local-docker.mjs";
import { accrualChecks } from "./local-capabilities.mjs";
const company=fixture.company;
const segment = "pc_accrual_air";
export function seedAccounts(shipment) {
  sql("lp","INSERT INTO public.accounts(id,company_id,code,name,type,nature,level,sat_group_code) VALUES " +
    "('pc_cta_cxc','pc_empresa_a','105.01','Clientes prueba','ACTIVO','DEUDORA',2,'105.01')," +
    "('pc_cta_venta','pc_empresa_a','401.01','Ingresos prueba','INGRESOS','ACREEDORA',2,'401.01') ON CONFLICT(id) DO NOTHING;");
  sql("lp",`INSERT INTO business_segments(id,company_id,code,name,is_active)
    VALUES('${segment}','${company}','QA141','Aéreo de prueba',true) ON CONFLICT(id) DO NOTHING;
    INSERT INTO lc_mappings(company_id,key,account_id,segment_id) VALUES
      ('${company}','role:accrual_income','pc_cta_cxc',NULL),
      ('${company}','category:accrual_income:manual','pc_cta_venta',NULL),
      ('${company}','segment:${shipment}',NULL,'${segment}')
    ON CONFLICT(company_id,key) DO UPDATE SET account_id=excluded.account_id,segment_id=excluded.segment_id;`);
}
export function accrualLines(shipment,amount,concepto) {
  return [
    {accountId:"pc_cta_cxc",cargo:amount,abono:0,concepto},
    {accountId:"pc_cta_venta",cargo:0,abono:amount,concepto,shipmentId:shipment,businessSegmentId:segment},
  ];
}
export async function reviewFixture({event,shipment,owner,contador,ok,rpc,edge}) {
  const [year,month] = event.data.date.split("-").map(Number);
  const period = closed => call("lp","/rest/v1/period_locks?on_conflict=company_id,ejercicio,periodo",{
    method:"POST",token:owner,headers:{Prefer:"resolution=merge-duplicates,return=representation"},
    body:{company_id:company,ejercicio:year,periodo:month,is_locked:closed,notes:"Control local de integración"},
  });
  const lines=accrualLines(shipment,125,"Devengo de prueba");
  const review=(date=event.data.date)=>rpc("lc_review",{
    p_company:company,p_event:event.id,p_action:"approve",p_reason:"Control contable local",
    p_poliza:{fecha:date,tipo:"DIARIO",concepto:"Devengo de prueba"},
    p_movements:lines,
  },contador);
  if(event.status!=="approved"){
    const before=await review("2026-10-31");
    assert.match(before.data.message,accrualChecks ? /LC_DATE_MISMATCH/ : /LC_PERIOD_LOCKED/);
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
  const detail=sql("lp",`SELECT json_build_array(s.reference,m.abono,m.business_segment_id)
    FROM lc_shipments s JOIN poliza_movements m ON m.id=s.movement_id
    WHERE s.company_id='${company}' AND s.event_id='${event.id}' AND s.shipment_id='${shipment}'
      AND m.poliza_id='${approved.poliza_id}' AND m.account_id='pc_cta_venta'`);
  assert.deepEqual(JSON.parse(detail),["ELIMP00141",125,segment]);
  assert.equal(ok(await review(),"Reintento de aprobación").poliza_id,approved.poliza_id);
  ok(await edge("sync"),"Recoger acuse contable");
  const final=ok(await edge("status"),"Estado final").events.find(x=>x.id===event.id);
  assert.equal(final.status,"approved");assert.equal(final.poliza_id,approved.poliza_id);
  assert.equal(count(),earlier+(event.status==="approved"?0:1));
  console.log("Dos aprobaciones concurrentes y un reintento conservaron la misma póliza y el acuse en LC.",approved.poliza_id);
}
