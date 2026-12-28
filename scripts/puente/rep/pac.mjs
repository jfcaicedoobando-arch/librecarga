import assert from "node:assert/strict";
import http from "node:http";

// El SDK oficial genera el cuerpo y la clave. El simulador valida contra datos sintéticos
// independientes y conserva el mismo documento si la confirmación de emisión se pierde.
export async function pac(report) {
  const casos=[];
  const errors=[];
  function registrar(c) {
    const item = {c,creados:0,cancelados:0,avisos:0,consultas:0,acuse:0};
    casos.push(item);
    return item;
  }
  async function request(req,res) {
    const u = new URL(req.url,"http://127.0.0.1");
    const [,version,resource,id,download] = u.pathname.split("/");
    assert.equal(version,"v2");assert.equal(resource,"invoices");
    const send=(data,status=200)=>{
      res.writeHead(status,{"content-type":typeof data === "string"?"application/xml":"application/json"});
      res.end(typeof data==="string"?data:JSON.stringify(data));
    };
    const part=[];
    for await (const chunk of req) part.push(chunk);
    const payload=part.length?JSON.parse(Buffer.concat(part).toString("utf8")):null;
    const original=payload?.related_documents?.[0]?.documents?.[0];
    const item=casos.find(t=>id?[t.c.proveedor,t.c.reemplazo].includes(id):
      original?t.c.original===original:t.clave===u.searchParams.get("external_id"));
    assert.ok(item,"Documento ajeno al escenario");
    const {c}=item;
    const doc={type:"P",organization:"org-qa",currency:"XXX",livemode:false,total:0,status:"valid",
      series:"P",cancellation_status:"none"};
    const nuevo=()=>({...doc,id:c.reemplazo,uuid:c.nuevo,folio_number:c.folio+1,external_id:item.clave});
    report.pac.push({caso:c.modo,method:req.method,operation:download??(id?"invoice":"invoices")});
    if(req.method==="POST") {
      assert.equal(item.creados++,0);
      const pago=payload.complements[0].data[0];
      const dr=pago.related_documents[0];
      assert.deepEqual(payload.related_documents,[{relationship:"04",documents:[c.original]}]);
      assert.match(payload.external_id,/^SUST:[0-9a-f-]{36}$/);
      assert.equal(payload.idempotency_key,payload.external_id);
      assert.equal(pago.exchange,17);assert.equal(pago.date,c.fecha);assert.equal(pago.currency,"USD");
      assert.equal(dr.uuid,c.cfdi);assert.equal(dr.amount,c.monto);assert.equal(dr.last_balance,c.monto);
      assert.equal(dr.installment,1);assert.equal(dr.currency,"USD");
      assert.deepEqual(dr.taxes.map(t=>[t.rate,t.base]).sort(),c.tasas.map(([t,b])=>[t,b]).sort());
      item.clave=payload.external_id;
      if(c.modo==="perdida") {
        // Perder el cuerpo después de que el proveedor ya acusó la recepción.
        // Una desconexión previa a las cabeceras permitiría un reintento de transporte.
        res.writeHead(200,{"content-type":"application/json","content-length":1024});
        res.write('{"id":');
        return setTimeout(()=>res.destroy(),80);
      }
      return send(nuevo());
    }
    if(req.method==="DELETE") {
      assert.equal(item.cancelados++,0);
      assert.equal(id,c.proveedor);assert.equal(u.searchParams.get("motive"),"01");
      assert.equal(u.searchParams.get("substitution"),c.reemplazo);
      return send({...doc,id,uuid:c.original,cancellation_status:"pending"});
    }
    assert.equal(req.method,"GET");
    if(!id) {item.consultas++;return send({data:[nuevo()]});}
    if(download==="xml"){
      assert.equal(id,c.reemplazo);
      return send(c.modo==="ajeno"?c.xmlNuevo.replace('TipoRelacion="04"','TipoRelacion="03"'):c.xmlNuevo);
    }
    if(download==="cancellation_receipt") {
      assert.equal(id,c.proveedor);
      if(c.modo==="sinAcuse" && !item.acuse++)return send("<Acuse/>");
      return send(`<Acuse><Folios><UUID>${c.original}</UUID></Folios></Acuse>`);
    }
    if(id===c.reemplazo) return send(nuevo());
    if(!item.cancelados) return send({...doc,id,uuid:c.original});
    const estado=item.avisos++===0?"pending":c.modo==="rechazo"?"rejected":"accepted";
    return send({...doc,id,uuid:c.original,status:estado==="accepted"?"canceled":"valid",
      cancellation_status:estado,cancellation:{motive:"01",substitutionUUID:c.nuevo}});
  }
  const server=http.createServer((req,res)=>request(req,res).catch(e=>{
    errors.push(e);console.error(e.message);res.writeHead(500);res.end();
  }));
  await new Promise((ok,err)=>server.once("error",err).listen(0,"127.0.0.1",ok));
  return {url:"http://127.0.0.1:"+server.address().port,registrar,errors,
    stop(){server.closeAllConnections();server.close();}};
}
