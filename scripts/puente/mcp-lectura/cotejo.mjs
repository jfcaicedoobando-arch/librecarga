import assert from "node:assert/strict";
import { conexion } from "./cliente.mjs";
import { persona } from "./semilla.mjs";
import { bancos, h1, linea, uid } from "./semilla01.mjs";
import { h4,h5,h6 } from "./cartera.mjs";
import { muestraRemesa } from "./remesa.mjs";
import { borrador, evento, prepararCotejo } from "./semillaCotejo.mjs";

const muestra = {vista:"eventos",inicio:"2026-02-03",fin:"2026-02-03",evento:evento(2)};
const cuenta = bancos[0], mes = "2026-12";
const tradicional = {vista:"banco",libro:"tradicional",mes,cuenta};
const historico = {vista:"corte",fecha:"2026-04-15"};
export const grupo02 = [
  [h4,{vista:"cobrar",referencia:"2026-12-01",tercero:uid(809)}],
  [h5,muestra],
  [h6,muestraRemesa,muestraRemesa,{error:"MCP_ACCESO"}],
];

export async function cotejos(ctx) {
  const caso = ctx.probar;
  const c = await conexion(ctx,await persona("qa-cotejo","contador"),"lectura");
  await c.habilitar([h5,h1,h4]);
  const {cliente,revocar,restaurar} = await prepararCotejo(ctx,c);
  const leer = async args=>{
    const r = await cliente.leer(h5,args);
    assert.equal(r.alcance,"ambos",JSON.stringify(ctx.informe.red));
    assert.equal(r.estado,"paused");
    return r;
  };
  const eventoLocal = async i=>(await leer({...muestra,evento:evento(i)})).filas[0];
  await caso("H5-01",async()=>{
    const r = await eventoLocal(1);
    assert.deepEqual([r.cola,r.intentos,r.recepcion],["queued",0,"sin_confirmacion"]);
    return {pausa:true,cola:r.cola,intentos:r.intentos};
  });
  await caso("H5-02",async()=>{
    const r = await eventoLocal(2);
    assert.equal(r.recepcion,"recibido");
    assert.equal(r.acuseFaltante,true);
    assert.equal(r.intentos,0);
    return {id:r.evento,recibido:true,acuse:false};
  });
  await caso("H5-03",async()=>{
    const r = await eventoLocal(3);
    assert.deepEqual([r.version,r.versionesDestino,r.recepcion,r.polizaDestino],["2",["1"],"sin_confirmacion",null]);
    return {id:r.evento,version:"2",destino:r.versionesDestino};
  });
  await caso("H5-04",async()=>{
    const r = await leer(tradicional);
    const doc = r.resumen.documentos[0], f = r.filas[0];
    assert(doc.recibido && doc.equivalencia && !doc.incorporado);
    assert.equal(doc.statementId,uid(1800));
    assert.equal(doc.estado,"verificado_con_movimientos");
    assert.equal(f.contabilidad.etapa,"awaiting_incorporation");
    assert.equal(f.contabilidad.incorporada,false);
    return {doc,linea:f.linea,etapa:f.contabilidad.etapa};
  });
  await caso("H5-05",async()=>{
    const r = await leer(tradicional), f = r.filas[1];
    const t = f.contabilidad;
    assert(t.incorporada);
    assert.deepEqual([f.linea,Number(f.importe),Number(t.aplicado),Number(t.remanente),Number(t.contabilizado),t.polizas],
      [linea(1800,2),500,300,200,300,["pol-qa"]]);
    return {id:f.linea,...t};
  });
  await caso("H5-06",async()=>{
    const a = await leer(tradicional), b = await leer({...tradicional,cuenta:bancos[1]});
    assert.equal(a.filas[0].fecha,b.filas[0].fecha);
    assert.equal(a.filas[0].importe,b.filas[0].importe);
    assert(a.resumen.documentos[0].equivalencia && b.resumen.documentos[0].recibido);
    assert.equal(b.resumen.documentos[0].equivalencia,false);
    assert(b.incompleta && b.filas[0].contabilidad===null);
    return {cuentaA:true,cuentaB:false};
  });
  await caso("H5-07",async()=>{
    const p = {vista:"eventos",inicio:"2026-02-01",fin:"2026-03-05"};
    const a = await leer(p), b = await leer({...p,cursor:a.siguienteCursor});
    assert.deepEqual([a.resumen.ventanas,a.resumen.paginas,a.total,a.filas.length,b.filas.length,b.siguienteCursor],[2,3,51,50,1,null]);
    const ids = [...a.filas,...b.filas].map(f=>f.evento+":"+f.version).sort();
    assert.deepEqual(ids,Array.from({length:51},(_,k)=>evento(k+1)+":"+(k===2?2:k+101)).sort());
    return {ventanas:2,paginasOrigen:3,paginasCliente:2,unicos:new Set(ids).size};
  });
  await caso("H5-08",async()=>{
    const r = await leer({vista:"eventos",inicio:"2026-11-25",fin:"2026-11-25",evento:evento(60)});
    const [f] = r.filas, p = f.paridadPuente;
    assert.deepEqual([f.tcPreparado,f.discrepanciaTc],[null,null]);
    assert.deepEqual([p.tcCobro,p.tcRep,p.origenRep,p.discrepancia],[18,19,"rep_sustituto",true]);
    return {envio:null,cobro:p.tcCobro,rep:p.tcRep,origen:p.origenRep};
  });
  await caso("H5-09",async()=>{
    const r = await leer(historico);
    assert(r.parcial && r.pendiente);
    assert.equal(r.filas.filter(f=>f.diferencia===0).length,4);
    const costo = r.filas.find(f=>f.indicador==="costs");
    assert(costo.faltaEquivalencia && costo.diferencia===null && costo.destino===null);
    return {fecha:r.corte,parcial:true,metricas:r.filas};
  });
  await caso("H5-10",async()=>{
    const p = {...tradicional,libro:"reconstruido"};
    await cliente.leer(h5,p,{rpc:-32602});
    const a = await leer(tradicional), b = await leer({...p,idLibro:borrador});
    assert.equal(a.filas[1].linea,b.filas[1].linea);
    assert.equal(b.consulta.idLibro,borrador);
    assert.equal(Number(a.filas[1].contabilidad.aplicado),300);
    assert.equal(b.filas[1].contabilidad.incorporada,false);
    assert.deepEqual(b.filas[1].contabilidad.polizas,[]);
    const ajeno = await cliente.leer(h5,{...p,idLibro:uid(1999)});
    assert.equal(ajeno.alcance,"solo_origen");
    assert(ajeno.filas.every(f=>!f.contabilidad));
    return {linea:a.filas[1].linea,tradicional:300,borrador:"sin_incorporar",sinPermiso:ajeno.alcance};
  });
  await caso("X06",async()=>{
    const a = await cliente.leer(h1,{mes,cuenta}), b = await leer(tradicional);
    const [f] = b.filas, operativa = a.filas.find(x=>x.id===f.linea);
    assert.equal(Number(operativa.remanente),0);
    assert.equal(Number(f.aplicado),500);
    assert.equal(f.contabilidad.etapa,"awaiting_incorporation");
    return {id:f.linea,operativa:operativa.aplicado,destino:f.contabilidad.etapa};
  });
  await caso("X07",async()=>{
    const a = await cliente.leer(h4,{vista:"cobrar",tercero:uid(809),referencia:historico.fecha});
    const b = await leer({...historico,corteCartera:a.corte});
    assert.equal(a.resumen.alcance,"saldos_actuales");
    assert.equal(Number(a.filas[0].saldo),600);
    assert.equal(b.filas.find(f=>f.indicador==="cxc").origen,0);
    assert(!b.compatible && b.comparacionCartera==="cortes_incompatibles");
    await revocar();
    const sinAcceso = await cliente.leer(h5,muestra);
    assert.equal(sinAcceso.alcance,"solo_origen");
    assert.equal(sinAcceso.filas[0].recepcion,"sin_acceso");
    return {saldoActual:a.filas[0].saldo,corte:a.corte,historico:b.corte,compatible:false,revocada:sinAcceso.alcance};
  });
  restaurar();
  await c.revocar();
}
