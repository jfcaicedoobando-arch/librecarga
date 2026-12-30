import assert from "node:assert/strict";
import { cuentaA } from "./semilla.mjs";
import { bancos, cliente, cobro, factura, foto, h1, h2, lecturaBanco, linea, movimiento, org, uid } from "./semilla01.mjs";

export function lote(ctx, n, dia, evidencia, importe, total, pagos, aplicado) {
  const id = uid(n);
  return `INSERT INTO public.pagos_factura_lote(id,organization_id,cliente_id,fecha_pago,moneda,monto_total,cuenta_bancaria_id)
        VALUES('${id}','${org}','${cliente}','${dia}','MXN',${importe},'${cuentaA}');
      ${Array.from({length:pagos},(_,i)=>factura(n+10+i,dia)+cobro(n+20+i,n+10+i,dia,total/pagos,"NoAplica",id)).join("\n")}
      ${movimiento(ctx,uid(n+1),evidencia,importe,aplicado,id)}`;
}

export async function excepciones(ctx,c) {
  const caso = ctx.probar, actor = ctx.admin.sesion.user.id;
  const leer = (m,datos={},opciones) => c.leer(h1,{mes:"2026-"+String(m).padStart(2,"0"),...datos},opciones);
  await caso("H1-01",async()=>{
    const a = await leer(1), b = await leer(1,{cursor:a.siguienteCursor});
    const r = [...a.filas,...b.filas];
    assert.equal(a.total,102);
    assert.equal(new Set(r.map(x=>x.id)).size,102);
    assert.equal(b.siguienteCursor,null);
    assert.equal(a.resumen.completa,true);
    assert.deepEqual(bancos.map(id=>r.filter(q=>q.cuenta===id && Number(q.remanente)>0).length),[0,23,53,3,0]);
    assert.deepEqual([a.resumen.conRemanente,a.resumen.sinRemanente],[79,23]);
    assert.equal(a.resumen.meses.filter(m=>m.estado==="verificado_sin_movimientos").length,1);
    assert.deepEqual(a.resumen.remanentes,{ MXN:"76000.00", USD:"3000.00" });
    const usd = await leer(1,{moneda:"USD",causa:"remanente"});
    assert.equal(usd.total,3);
    return { unicas:r.length, saldos:a.resumen.remanentes, pendientes:79, cubiertas:23, sinMovimientos:1 };
  });
  await caso("H1-02",async()=>{
    const estados = [];
    for(const m of [2,3]){
      const x = await leer(m,{cuenta:cuentaA});
      assert.equal(x.total,0);
      assert.equal(x.resumen.completa,m===3);
      estados.push(x.resumen.meses[0].estado);
    }
    assert.deepEqual(estados,["sin_evidencia","verificado_sin_movimientos"]);
    return { estados };
  });
  await caso("H1-03",async()=>{
    const estados = [];
    for(const [i,estado] of ["received","review","withdrawn"].entries()){
      if(i) await foto(ctx,lecturaBanco(uid(307),estado,actor,i+1));
      const x = await leer(4,{cuenta:cuentaA});
      assert.equal(x.resumen.completa,false);
      estados.push(x.resumen.meses[0].estado);
    }
    assert.deepEqual(estados,["recibido","en_revision","retirado"]);
    return { estados };
  });
  await caso("H1-04",async()=>{
    const x = await leer(5,{cuenta:cuentaA});
    const [m] = x.resumen.meses;
    assert.deepEqual([x.resumen.completa,m.cantidadDocumentos,m.documentos.length,m.documentosTruncados],[false,5,4,true]);
    assert.match(x.advertencia,/Acota/);
    return { documentos:5, visibles:4, aviso:x.advertencia };
  });
  await caso("H1-05",async()=>{
    const a = await leer(6,{cuenta:cuentaA});
    const b = await leer(6,{cuenta:cuentaA,cursor:a.siguienteCursor});
    const ids = [...a.filas,...b.filas].map(q=>q.id);
    assert.deepEqual(ids,Array.from({length:101},(_,i)=>linea(313,i+1)));
    assert.deepEqual([a.filas.length,b.filas.length,b.siguienteCursor],[100,1,null]);
    return { paginas:[100,1], unicas:ids.length };
  });
  await caso("H1-06",async()=>{
    const args = { cuenta:cuentaA, linea:linea(314), statementId:uid(314), version:1 };
    await foto(ctx, lote(ctx,410,"2026-07-05",args.linea,400,400,4,400)+
      Array.from({length:4},(_,i)=>movimiento(ctx,uid(451+i),args.linea,150)).join("\n")+
      `UPDATE public.banco_aplicaciones SET creado=now()+interval '1 second' WHERE movimiento_id='${uid(411)}';`);
    const a = await leer(7,args), d = a.resumen.detalle;
    assert.equal(a.total,1);
    const b = (await leer(7,{...args,paginaHistorial:d.siguienteHistorial})).resumen.detalle;
    const ev = d.historial[0];
    const e = (await leer(7,{...args,aplicacion:ev.id,paginaDocumentos:ev.siguienteDocumentos})).resumen.detalle.historial[0];
    assert.deepEqual([d.historial.length,b.historial.length,ev.documentos.length,e.documentos.length],[4,1,3,1]);
    assert.equal(new Set([...d.historial,...b.historial].map(x=>x.id)).size,5);
    assert.equal(new Set([...ev.documentos,...e.documentos].map(x=>x.pago)).size,4);
    return { lineas:a.total, historial:[4,1], documentos:[3,1] };
  });
  await caso("H1-07",async()=>{
    const saldo = async()=>Number((await leer(7)).filas.find(f=>f.id===linea(314,2)).remanente);
    await foto(ctx,movimiento(ctx,uid(456),linea(314,2),600)+movimiento(ctx,uid(457),linea(314,2),200));
    const antes = await saldo();
    await foto(ctx,`INSERT INTO public.banco_aplicaciones(evidencia_id,movimiento_id,importe,motivo,autor,solicitud,reverso)
       SELECT evidencia_id,movimiento_id,importe,'Reversa sintética',autor,gen_random_uuid(),id
         FROM public.banco_aplicaciones WHERE movimiento_id='${uid(457)}';`);
    const despues = await saldo();
    assert.deepEqual([antes,despues],[200,400]);
    return { antes,despues };
  });
  await caso("H1-08",async()=>{
    await foto(ctx,`INSERT INTO public.banco_revision(evidencia_id,naturaleza,soporte,aclaracion,detalle,autor)
      VALUES('${linea(314,3)}','Cobro','Por revisar',true,'Favor revisar aviso de cobro','${actor}');`);
    const x = await leer(7,{causa:"aclaracion"});
    assert.equal(x.total,1);
    const [f] = x.filas;
    assert.deepEqual(f.motivos,["remanente","aclaracion","sin_aviso"]);
    assert.equal(Number(x.resumen.remanentes.MXN),1000);
    assert.equal(new URL(f.url).searchParams.get("linea"),linea(314,3));
    ctx.ficha = f;
    return { id:f.id, motivos:f.motivos, saldo:f.remanente, enlace:f.url };
  });
  await caso("H1-09",async()=>{
    const antes = await leer(6);
    await foto(ctx,lecturaBanco(uid(313),"verified",actor,2));
    const fallo = await leer(6,{cursor:antes.siguienteCursor},{error:"MCP_VERSION"});
    const despues = await leer(6);
    assert(despues.filas.every(f=>f.version===2));
    assert.notEqual(antes.siguienteCursor,despues.siguienteCursor);
    return { error:fallo.error, version:2 };
  });
  await caso("H1-10",async()=>{
    await foto(ctx,lote(ctx,460,"2026-08-05",linea(315),1000,900,2,900));
    const x = await leer(8,{causa:"lote"});
    const [r] = x.filas[0].lotes;
    assert.deepEqual([r.auxiliar,r.aplicaciones,r.banco,r.diferenciaAuxiliar,r.diferenciaBanco].map(Number),[1000,900,950,100,50]);
    return r;
  });
}

export async function cruceCobro(ctx,c) {
  await ctx.probar("X01",async()=>{
    const [b,p] = await Promise.all([c.leer(h1,{mes:"2026-09"}),c.leer(h2,{inicio:"2026-09-05",fin:"2026-09-05"})]);
    assert.equal(Number(b.filas[0].remanente),0);
    assert.equal(p.filas.filter(x=>x.id===uid(511)&&x.tipo==="rep_pendiente"&&x.conciliado).length,1);
    return { linea:b.filas[0].id, cobro:uid(511), saldo:0, rep:"pendiente" };
  });
}
