import assert from "node:assert/strict";
import { cliente, cobro, factura, foto, h2, linea, movimiento, org, otherOrg, otroCliente, uid } from "./semilla01.mjs";

const dia = "2026-09-05";
const intervalo = { inicio:dia, fin:dia };
export const desplazar = (d,n) => new Date(Date.parse(d)+n*86400000).toISOString().slice(0,10);

export async function facturacion(ctx,c) {
  const caso = ctx.probar;
  const leer = datos=>c.leer(h2,{...intervalo,...datos});
  await caso("H2-01",async()=>{
    await foto(ctx, factura(501,dia)+factura(502,dia)+cobro(511,501,dia,1000,"Pendiente")+
      cobro(512,502,dia,350,"Error")+movimiento(ctx,uid(521),linea(316),1000,1000,null,uid(511))+
      factura(503,dia,"Borrador",otherOrg,otroCliente)+
      `UPDATE public.facturas SET numero='F-501' WHERE id='${uid(503)}';`);
    const x = await leer({});
    assert.deepEqual([x.total,x.resumen.repPendientes,x.resumen.repErrores],[2,1,1]);
    const error = await leer({tipo:"rep_error",cliente});
    assert.deepEqual(error.filas.map(q=>q.id),[uid(512)]);
    assert.equal(new URL(error.filas[0].url).hash,"#cobro-"+uid(512));
    return { pendientes:1, errores:1, url:error.filas[0].url };
  });
  await caso("H2-02",async()=>{
    await foto(ctx,factura(504,dia)+factura(505,dia,"Cancelada")+cobro(514,504,dia,150,"Error")+
      cobro(515,505,dia,150,"Pendiente")+`UPDATE public.pagos_factura SET deleted_at=now() WHERE id='${uid(514)}';`);
    const x = await leer({});
    assert.deepEqual(x.filas.map(q=>q.id),[uid(512),uid(511)]);
    return { excluidos:[uid(514),uid(515)], total:x.total };
  });
  await caso("H2-03",async()=>{
    const x = await leer({tipo:"rep_pendiente"});
    const [f] = x.filas;
    assert.equal(f.id,uid(511));
    assert(f.conciliado);
    assert.match(f.paso,/ya registrado/);
    ctx.cobro = f;
    return f;
  });
  const borradores = { inicio:"2026-06-30",fin:"2026-07-01",tipo:"borrador" };
  await caso("H2-04",async()=>{
    await foto(ctx,factura(530,borradores.inicio,"Borrador")+factura(531,borradores.fin,"Borrador"));
    const x = await leer(borradores);
    assert.deepEqual(x.filas.map(f=>f.fecha),[borradores.fin]);
    return { incluida:x.filas[0].folio, corte:x.filas[0].fecha };
  });
  await caso("H2-05",async()=>{
    await foto(ctx,factura(532,borradores.fin,"Borrador")+factura(533,borradores.fin)+
      `UPDATE public.facturas SET facturapi_id='registro-laboratorio' WHERE id='${uid(532)}';`);
    const x = await leer(borradores);
    assert.deepEqual(x.filas.map(f=>f.id),[uid(531)]);
    return { excluidas:[uid(532),uid(533)], total:x.total };
  });
  await caso("H2-06",async()=>{
    await foto(ctx,`INSERT INTO public.facturas(id,organization_id,cliente_id,cliente_nombre,numero,
      fecha_emision,fecha_vencimiento,estado,total,subtotal,iva,moneda,ambiente)
      SELECT ('91681000-0000-4000-8000-'||lpad((6000+i)::text,12,'0'))::uuid,'${org}','${cliente}','PRUEBA',
      'B-'||i,'2026-07-01','2026-07-31','Borrador',100,100,0,'MXN','sandbox' FROM generate_series(1,500) i;`);
    const ids = [], paginas = [];
    let cursor;
    do {
      const x = await leer({...borradores,cursor});
      assert.equal(x.total,501);
      assert.match(x.advertencia,/500/);
      ids.push(...x.filas.map(f=>f.id));
      paginas.push(x.filas.length);
      cursor=x.siguienteCursor;
    } while(cursor && paginas.length<7);
    const db = ctx.verificar.db.lc;
    const esperado = await db`SELECT id FROM public.facturas WHERE organization_id=${org}
      AND fecha_emision='2026-07-01' AND estado='Borrador' AND facturapi_id IS NULL ORDER BY id`;
    assert.deepEqual(ids,esperado.map(f=>f.id));
    assert.equal(new Set(ids).size,501);
    return { unicas:ids.length,paginas,topeVisual:500 };
  });
  const hoy = ctx.informe.dia;
  const ventas = { inicio:desplazar(hoy,-3), fin:desplazar(hoy,5),tipo:"venta",cliente };
  const embarque = (n,delta) => `INSERT INTO public.embarques(id,organization_id,expediente,cliente_id,cliente_nombre,modo,tipo,
      estado,eta,tipo_cambio_usd) VALUES('${uid(n)}','${org}','ELLAB${n}','${cliente}','PRUEBA','Marítimo','Importación',
        'Confirmado','${desplazar(hoy,delta)}',NULL);`;
  const venta = (n,e,monto,moneda="MXN",estado="pendiente",proforma=null) =>
    `INSERT INTO public.conceptos_venta(id,embarque_id,organization_id,descripcion,cantidad,precio_unitario,total,
       moneda,estado_facturacion,proforma_id)
     VALUES('${uid(n)}','${uid(e)}','${org}','Venta de prueba',1,${monto},${monto},'${moneda}','${estado}',
       ${proforma?"'"+uid(proforma)+"'":"NULL"});`;
  await caso("H2-07",async()=>{
    await foto(ctx,embarque(540,3)+embarque(541,4)+venta(550,540,100)+venta(551,541,100));
    const x = await leer(ventas);
    assert.equal(x.resumen.hoy,hoy);
    assert.equal(x.resumen.limiteEta,desplazar(hoy,3));
    assert.deepEqual(x.filas.map(f=>f.id),[uid(540)]);
    return { hoy, limite:x.resumen.limiteEta, incluida:x.filas[0].fecha, excluida:desplazar(hoy,4) };
  });
  await caso("H2-08",async()=>{
    await foto(ctx,embarque(542,0)+factura(534,hoy)+venta(552,542,1000,"MXN","facturado")+
      `INSERT INTO public.factura_embarques(organization_id,factura_id,embarque_id,activa)
       VALUES('${org}','${uid(534)}','${uid(542)}',true);`);
    assert(!(await leer(ventas)).filas.some(f=>f.id===uid(542)));
    await foto(ctx,venta(553,542,75));
    const nuevas = (await leer(ventas)).filas.filter(f=>f.id===uid(542));
    assert.equal(nuevas.length,1);
    const [v] = nuevas[0].conceptos;
    assert.deepEqual([Number(v.cubierto),Number(v.pendiente),...v.ids],[1000,75,uid(553)]);
    return v;
  });
  await caso("H2-09",async()=>{
    await foto(ctx,embarque(543,0)+`INSERT INTO public.proformas(id,numero,organization_id,embarque_id,cliente_id,cliente_nombre,
      expediente,estado_proforma) VALUES('${uid(560)}','PR-560','${org}','${uid(543)}','${cliente}','PRUEBA','ELLAB543','facturada');`+
      venta(554,543,250,"MXN","en_proforma",560));
    const x = await leer(ventas);
    assert(!x.filas.some(f=>f.id===uid(543)));
    assert.equal(x.total,2);
    return { cubierta:uid(543), total:x.total };
  });
  await caso("H2-10",async()=>{
    await foto(ctx,embarque(544,-1)+venta(555,544,20,"USD")+venta(556,544,300));
    const x = await leer(ventas);
    const f = x.filas.find(f=>f.id===uid(544));
    assert.deepEqual(f.conceptos.map(t=>[t.moneda,Number(t.pendiente),t.sinTasa]),[["MXN",300,false],["USD",20,true]]);
    assert(!("totalMxn" in f));
    return { divisas:f.conceptos };
  });
}
