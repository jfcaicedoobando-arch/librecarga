import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { address } from "../local-fixtures.mjs";
import { erp } from "./servidor.mjs";
import { conexion } from "./cliente.mjs";
import { persona, cuentaA } from "./semilla.mjs";
import { banco, cobro, factura, foto, h1, h3, lecturaBanco, linea, movimiento, org, uid } from "./semilla01.mjs";
import { h6 } from "./cartera.mjs";

const ct = cuentaA, doc = 1100;
const evidencia = i=>linea(doc,i);
const movimientos = i=>uid(1200+i);
const partida = (i,importe)=>({movimiento:movimientos(i),importe});
const deposito = (i,partidas,aviso)=>({linea:evidencia(i),statementId:uid(doc),version:2,partidas,aviso});
const grupo = (n,inicio=0)=>Array.from({length:n},(_,i)=>partida(inicio+i,100));
const args = depositos=>({cuenta:ct,depositos});
const fecha = d=>"2026-11-"+String(d).padStart(2,"0");
export const muestraRemesa = args([deposito(5,grupo(2,4),uid(1505))]);

function auxiliar(ctx,i,k,monto=100) {
  return factura(1300+k,fecha(i))+cobro(1400+k,1300+k,fecha(i),monto)+
    movimiento(ctx,movimientos(k),evidencia(i),monto,0,null,uid(1400+k));
}

function aviso(ctx,i,partidas,version=2) {
  const ordenadas = [...partidas].sort((a,b)=>a.movimiento.localeCompare(b.movimiento));
  const lista = ordenadas.map(f=>"'"+f.movimiento+"'").join(",");
  return `INSERT INTO public.banco_expedientes_cobro(id,organization_id,cuenta_id,linea,estado_id,version,
      referencia,partidas,desglose,motivo,contenido,huella,autor)
    VALUES('${uid(1500+i)}','${org}','${ct}','${evidencia(i)}','${uid(doc)}',${version},'LAB-REF-${i}',
      '${JSON.stringify(ordenadas)}',public._ag09_desglose('${ct}','${org}',ARRAY[${lista}]::uuid[]),
      'Aviso de laboratorio','aviso',repeat('d',64),'${ctx.admin.sesion.user.id}');`;
}

async function sembrarRemesas(ctx) {
  const montos = [600,400,200,200,200,200,250,200,1000,1100,100,300,600,600,100,300];
  await foto(ctx,banco(ctx,doc,"2026-11",montos.length)+montos.map((monto,i)=>
    `UPDATE public.banco_evidencias SET fecha='${fecha(i===1?1:i===7?7:i===14?14:i+1)}',importe=${monto},
      referencia='${i===2?"":"LAB-REF-"+(i+1)}' WHERE id='${evidencia(i+1)}';`).join("\n")+
    lecturaBanco(uid(doc),"verified",ctx.admin.sesion.user.id,2)+
    auxiliar(ctx,1,0,700)+auxiliar(ctx,1,1,300)+auxiliar(ctx,3,2,200)+auxiliar(ctx,3,3,200)+
    auxiliar(ctx,7,10,400)+auxiliar(ctx,12,11,300)+auxiliar(ctx,14,12,700)+
    [[4,6,2],[5,4,2],[6,8,2],[9,20,10],[10,30,11],[11,41,13],[13,60,6]].map(([i,k,n])=>
      Array.from({length:n},(_,j)=>auxiliar(ctx,i,k+j)).join("\n")).join("\n")+
    aviso(ctx,2,[partida(0,100),partida(1,300)])+aviso(ctx,4,grupo(2,6),1)+
    aviso(ctx,5,grupo(2,4))+aviso(ctx,6,grupo(2,8))+aviso(ctx,9,grupo(10,20))+
    aviso(ctx,10,grupo(11,30))+aviso(ctx,13,grupo(6,60)));
}

async function propuesta(ctx,c,d) {
  const db = ctx.verificar.db.lc;
  const pedido = { accion:"vinculos",modo:"remesa",cuenta:ct,statementId:d.statementId,version:d.version,
    motivo:"Distribución exacta del depósito en el laboratorio",clave:randomUUID(),
    partidas:d.partidas.map(f=>({...f,linea:d.linea})) };
  await ctx.limitar(c.usuario.sesion.user.id);
  const [{s}] = await db`SELECT public.mcp_servicio(k.huella,'preparar',${db.json(pedido)}) s
    FROM public.mcp_accesos k WHERE k.id=${c.id} AND k.org=${org} AND k.preparar`;
  assert(s?.id,s?.error);
  return s;
}

export async function remesas(ctx) {
  await sembrarRemesas(ctx);
  const usuario = await persona("qa-remesas","admin_org"), c = await conexion(ctx,usuario,"preparacion");
  await c.habilitar([h6,h3,h1]);
  const caso = ctx.probar, db = ctx.verificar.db.lc;
  const leer = (...ds)=>c.leer(h6,args(ds));
  const saldo = async i=>(await c.leer(h1,{mes:"2026-11",cuenta:ct})).filas.find(f=>f.id===evidencia(i));
  await caso("H6-01",async()=>{
    const x = await leer(deposito(1,[partida(0,600)]),deposito(2,[partida(0,100),partida(1,300)],uid(1502)));
    assert(x.viable && x.soloErp);
    assert.equal(x.numeroPartidas,3);
    assert.equal(x.movimientos.length,2);
    for(const f of [...x.depositos,...x.movimientos]) assert.equal(Number(f.remanente),0);
    assert.deepEqual(x.movimientos.map(q=>Number(q.simulado)),[700,300]);
    assert.deepEqual(x.depositos.map(q=>q.partidas.map(f=>f.documentos[0].factura)),[[uid(1300)],[uid(1300),uid(1301)]]);
    return { depositos:[600,400], simulados:[700,300], remanentes:[0,0,0,0] };
  });
  await caso("H6-02",async()=>{
    const x = await leer(deposito(3));
    const [d] = x.depositos;
    assert(!x.viable && d.ambigua && !d.incompleta);
    assert.deepEqual(d.candidatos,[movimientos(2),movimientos(3)]);
    assert.equal(x.numeroPartidas,0);
    return { ambigua:true, candidatos:2, elegidos:0 };
  });
  await caso("H6-03",async()=>{
    const x = await leer(deposito(4,grupo(2,6),uid(1504)));
    assert.equal(x.depositos[0].estadoAviso,"desactualizado");
    const y = await leer(deposito(3,[partida(2,100),partida(3,100)]));
    assert.equal(y.depositos[0].estadoAviso,"faltante");
    assert(!y.viable);
    assert.equal(new URL(y.depositos[0].url).searchParams.get("linea"),evidencia(3));
    return { aviso:"faltante",url:y.depositos[0].url };
  });
  await caso("H6-04",async()=>{
    const x = await leer(deposito(4,grupo(2,6),uid(1504)));
    assert(!x.viable);
    assert.equal(x.depositos[0].estadoAviso,"desactualizado");
    return { versionAviso:1, versionBanco:2,estado:x.depositos[0].estadoAviso };
  });
  await caso("H6-05",async()=>{
    const x = await leer(deposito(5,grupo(2,4).reverse(),uid(1505)));
    assert(x.viable);
    assert.equal(x.depositos[0].estadoAviso,"vigente");
    assert.equal(x.revision,(await c.leer(h6,muestraRemesa)).revision);
    return { aviso:x.depositos[0].aviso, ordenIndependiente:true };
  });
  await caso("H6-06",async()=>{
    const x = await leer(deposito(6,[partida(8,99.99),partida(9,100)],uid(1506)));
    assert(!x.viable);
    assert.equal(x.depositos[0].estadoAviso,"desactualizado");
    assert.equal(Number(x.depositos[0].remanente),0.01);
    return { diferencia:x.depositos[0].remanente, viable:false };
  });
  await caso("H6-07",async()=>{
    const x = await leer(deposito(7,[partida(10,250)]),deposito(8,[partida(10,200)]));
    assert(!x.viable);
    assert.equal(x.movimientos.length,1);
    assert.equal(Number(x.movimientos[0].exceso),50);
    return x.movimientos[0];
  });
  await caso("H6-08",async()=>{
    const a = await leer(deposito(9,grupo(10,20),uid(1509))), b = await leer(deposito(10,grupo(11,30),uid(1510)));
    assert(a.viable && b.viable);
    assert.deepEqual([a.numeroPartidas,a.soloErp,b.numeroPartidas,b.soloErp],[10,false,11,true]);
    return { diez:"revisión", once:"ERP completo" };
  });
  await caso("H6-09",async()=>{
    const x = await leer(deposito(11));
    const [d] = x.depositos;
    assert(d.incompleta && !x.viable && d.candidatos.length===12);
    return { candidatos:13,visibles:12,incompleta:true };
  });

  const aprobar = async (cliente,d)=>{
    const s = await propuesta(ctx,cliente,d);
    const r = await erp(cliente.usuario,"aprobar",{cuenta:ct,id:s.id,version:s.version,motivo:"Importes verificados en laboratorio"});
    assert.equal(r.acuse.solicitud,s.id);
  };
  const caduca = (d,x)=>c.leer(h6,{...args([d]),revision:x.revision},{error:"MCP_VERSION"});
  await caso("H6-10",async()=>{
    const d = deposito(12,[partida(11,200)]), x = await leer(d);
    assert.equal(Number(x.movimientos[0].disponible),300);
    const otro = await conexion(ctx,await persona("qa-otra-remesa","admin_org"),"preparacion");
    await aprobar(otro,deposito(12,[partida(11,100)]));
    await otro.revocar();
    await caduca(d,x);
    const y = await leer(d);
    assert.equal(Number(y.movimientos[0].disponible),200);
    return { anterior:300,disponible:200,caduco:true };
  });
  await caso("X03",async()=>{
    const d = deposito(13,grupo(6,60),uid(1513));
    const x = await leer(d);
    assert(x.viable && !x.soloErp);
    const s = await propuesta(ctx,c,d);
    const recuperar = async estado=>(await c.leer(h3,{estado})).filas.find(q=>q.id===s.id);
    const f = await recuperar("pendiente");
    let decisiones = 0,status;
    const captura = await ctx.visitar(usuario,f.url,1280,"remesa",async page=>{
      const boton = page.getByRole("button",{name:"Confirmar vínculos",exact:true});
      await boton.waitFor();
      await page.getByLabel("Motivo de tu decisión").fill("Seis vínculos revisados en el laboratorio");
      await page.getByRole("checkbox",{name:/Revisé la evidencia/}).check();
      await page.route("**/rest/v1/rpc/mcp_erp",async route=>{
        const req = route.request();
        if(req.method()!=="POST" || req.postDataJSON()?.p_accion!=="aprobar") return route.fallback();
        status = await route.fetch({url:address("lc")+"/rest/v1/rpc/mcp_erp",maxRedirects:0})
          .then(r=>r.status(),()=>0);
        decisiones++;
        await route.abort("failed");
      });
      await Promise.all([page.waitForEvent("requestfailed",r=>r.url().endsWith("/rpc/mcp_erp")),boton.click()]);
      await page.getByRole("button",{name:/comprobar acuse/i}).first().click();
      await page.getByText("6 vínculos registrados",{exact:true}).waitFor();
    });
    assert.equal(status,200);
    assert.equal((await recuperar("registrada")).acuse,s.id);
    const {acuse} = await c.leer("lc_estado",{id:s.id});
    assert.equal(acuse.solicitud,s.id);
    assert.equal(acuse.vinculos.length,6);
    assert.equal(Number((await saldo(13)).remanente),0);
    const [r] = await db`SELECT count(DISTINCT solicitud)::int solicitudes, count(*)::int aplicaciones,
        count(DISTINCT movimiento_id)::int movimientos, sum(importe)::int total
      FROM public.banco_aplicaciones WHERE evidencia_id=${evidencia(13)}`;
    assert.deepEqual([decisiones,r.solicitudes,r.aplicaciones,r.movimientos,r.total],[1,1,6,6,600]);
    return {decisiones,...r,captura};
  });
  await caso("X04",async()=>{
    const a = deposito(14,[partida(12,600)]), b = deposito(15,[partida(12,100)]);
    const antes = await leer(b), conjunto = await leer(a,b);
    assert(conjunto.viable && antes.viable);
    assert.equal(Number(conjunto.movimientos[0].remanente),0);
    await aprobar(c,a);
    await caduca(b,antes);
    const y = await leer(b);
    assert.equal(Number(y.movimientos[0].disponible),100);
    assert.equal(Number(y.movimientos[0].remanente),0);
    assert.equal(Number((await saldo(14)).remanente),0);
    assert.equal(Number((await saldo(15)).remanente),100);
    return { aplicado:600, disponible:100, pendienteBanco:100 };
  });
  await c.revocar();
}
