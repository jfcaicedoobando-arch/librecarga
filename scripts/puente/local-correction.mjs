import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { call } from "./local-fixtures.mjs";
import { sql } from "./local-docker.mjs";
import { accrualLines } from "./local-review.mjs";
import { legacyProducer, prepareSnapshot } from "./local-legacy-accrual.mjs";

export async function verifyCorrection(ctx) {
  const {org,company,concept,shipment,period,admin,contador,edge,rpc,ok,initial}=ctx;
  const list=async()=>ok(await call("lp","/rest/v1/lc_proposals?select=id,source,status,version,data,poliza_id,previous_poliza_id&company_id=eq."+company+"&source=eq."+concept+"&order=version.desc",{token:contador}),"Versiones del concepto");
  const initialRow=(await list()).find(r=>r.id===initial);
  let prior=initialRow.poliza_id;
  for(const amount of [150,0]) {
    const source=amount ? [{id:concept,descripcion:"Devengo de prueba",cantidad:1,precio_unitario:amount,total:amount,moneda:"MXN"}] : [];
    ok(await call("lc","/rest/v1/rpc/actualizar_embarque_con_contenedores",{
      method:"POST",token:admin,body:{p_embarque_id:shipment,p_embarque:{tipo_cambio_usd:20},
        p_conceptos_venta:source,p_conceptos_costo:[],p_request_id:randomUUID(),p_contenedores:null},
    }),"Guardar corrección en el embarque de origen");
    const origin=sql("lc","SELECT json_build_array(total, deleted_at IS NOT NULL) FROM public.conceptos_venta WHERE id='"+concept+"'");
    assert.deepEqual(JSON.parse(origin),[150,!amount]);
    if (amount && legacyProducer) prepareSnapshot(amount);
    ok(await edge("sync"),"Entregar la corrección de origen");
    const [item,...previous]=await list();
    assert.equal(item.previous_poliza_id,prior);
    assert.equal(item.status,"pending");
    assert.equal(item.data.state,amount?"active":"cancelled");
    if(amount)assert.equal(item.data.amount,amount);
    assert.ok(previous.some(x=>x.id===initial));
    if(amount)assert.equal(item.data.originalAmount-item.data.coveredAmount,amount);
    const payload={p_company:company,p_event:item.id,p_action:"approve",p_reason:"Corrección desde origen",
      p_poliza:{fecha:period,tipo:"DIARIO",concepto:"Corrección del devengo"},p_movements:amount?
        accrualLines(shipment,amount,"Corrección"):[]};
    const accepted=ok(await rpc("lc_review",payload,contador),"Aprobar corrección");
    assert.ok(accepted.reverse_id);assert.ok(accepted.poliza_id);
    const reversal=sql("lp","SELECT reversed_poliza_id FROM public.polizas WHERE company_id='"+company+"' AND id='"+accepted.reverse_id+"'");
    assert.equal(reversal,prior);
    assert.equal(ok(await rpc("lc_review",payload,contador),"Reintento de corrección").poliza_id,accepted.poliza_id);
    prior=accepted.poliza_id;
    ok(await edge("sync"),"Recoger acuse de la corrección");
    const entry=ok(await edge("status"),"Estado corregido").events.find(x=>x.id===item.id);
    assert.equal(entry.poliza_id,prior);assert.equal(entry.status,"approved");
    console.log(amount?"Importe corregido a 150 y póliza original revertida.":"Baja del concepto y reversión de los 150.",item.id,accepted.reverse_id);
  }
  const reconciliation=ok(await edge("reconciliation",{period}),"Comparativo posterior a la reversión");
  for(const metric of ["revenue","cxc"]){
    assert.equal(reconciliation.actual[metric],reconciliation.expected[metric],metric);
    assert.equal(reconciliation.actual[metric],0,metric+" saldo neto del fixture");
  }
  const net=sql("lp","SELECT coalesce(sum(profit),0)::numeric FROM public.lc_profit WHERE company_id='"+company+"' AND shipment_id='"+shipment+"'");
  assert.equal(Number(net),0);
  console.log("Reversión verificada: CxC e ingreso documental coinciden en cero y el expediente queda con utilidad neta cero.");
}
