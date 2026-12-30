import assert from "node:assert/strict";
import { call } from "../local-fixtures.mjs";
import { conexion } from "./cliente.mjs";
import { persona } from "./semilla.mjs";
import { cliente, foto, org, uid } from "./semilla01.mjs";
import { detalleDoc, h7, h8, h9 } from "./alertas.mjs";
import { muestraMargen } from "./margen.mjs";

const limite = "2026-06-10 12:00-06", primero = "2026-06-01 12:00-06";
const pendientes = {vista:"sin_respuesta"}, pricing = {vista:"pricing"};
export const grupo03 = [
  [h7,detalleDoc,detalleDoc,{error:"MCP_ACCESO"}],
  [h8,muestraMargen,muestraMargen,{error:"MCP_ACCESO"}],
  [h9,{...pendientes,segmento:"prospectos"}],
];
const valor = v=>v==null ? "NULL" : "'"+v+"'";
function cotizacion(n,creador,envio=limite,opciones={}) {
  const {op,kam,estado="Enviada",creacion=primero,prospecto=false,solicitud,borrada=false} = opciones;
  return `INSERT INTO public.cotizaciones(id,organization_id,folio,modo,tipo,estado,subtotal,moneda,
    origen,destino,fecha_vigencia,conceptos_venta,created_at,fecha_envio,created_by,vendedor_id,
    oportunidad_id,es_prospecto,cliente_id,cliente_nombre,pricing_solicitud_id,deleted_at)
    VALUES('${uid(n)}','${org}','ELQA${n}','Terrestre','Nacional','${estado}',20000,'MXN',
      'Guadalajara','Monterrey',CURRENT_DATE+180,
      '[{"descripcion":"Flete","concepto":"Flete","cantidad":1,"precio_unitario":20000,"total":20000,"moneda":"MXN"}]',
      '${creacion}',${valor(envio)},'${creador}',${valor(kam)},${valor(op && uid(op))},${prospecto},
      ${valor(prospecto ? null : cliente)},'Prueba',${valor(solicitud && uid(solicitud))},${borrada ? "now()" : "NULL"});`;
}
function oportunidad(n,vendedor) {
  return `INSERT INTO public.crm_oportunidades(id,organization_id,cliente_id,nombre,vendedor_id,etapa_id)
    SELECT '${uid(n)}','${org}','${cliente}','Oportunidad ${n}','${vendedor}',id FROM public.crm_etapas_pipeline
    WHERE organization_id='${org}' AND tipo='abierta' ORDER BY id LIMIT 1;`;
}
function solicitud(n,vendedor,ejecutivo,op=2511,estado="respondida") {
  return `INSERT INTO public.crm_solicitudes_pricing(id,organization_id,oportunidad_id,folio,solicitante_id,
    asignada_a,created_by,estado,version,created_at,recotizada_at,respondida_at)
    VALUES('${uid(n)}','${org}','${uid(op)}','ELPR${n}','${vendedor}',${valor(ejecutivo)},'${vendedor}',
      '${estado}',2,'${primero}','${limite}','${limite}');`;
}
function convertir(creador) {
  return cotizacion(2580,creador,"2026-06-03 12:00-06")+
    `INSERT INTO public.cotizacion_costos(id,organization_id,cotizacion_id,concepto,moneda,cantidad,costo_unitario,precio_venta)
     VALUES('${uid(2581)}','${org}','${uid(2580)}','Flete','MXN',1,12000,20000);`;
}

export async function seguimientos(ctx) {
  const vendedor = await persona("qa-ventas-a","vendedor"), otro = await persona("qa-ventas-b","vendedor");
  const asignado = await persona("qa-pricing","ejecutivo_pricing");
  const gerente = await persona("qa-ventas","gerente_comercial");
  await persona("qa-gerente-op","gerente_operaciones");
  const a = vendedor.sesion.user.id, b = otro.sesion.user.id, e = asignado.sesion.user.id;
  const ventas = await conexion(ctx,vendedor), segundo = await conexion(ctx,otro);
  const precio = await conexion(ctx,asignado), equipo = await conexion(ctx,gerente);
  for (const lector of [ventas,segundo,precio,equipo]) await lector.habilitar([h9]);
  const caso = ctx.probar, db = ctx.verificar.db.lc;
  const leer = (params={},c=ventas)=>c.leer(h9,{...pendientes,...params});
  const ids = r=>r.filas.map(f=>f.id);
  await foto(ctx,cotizacion(2501,a)+cotizacion(2502,a,"2026-06-10 12:01-06"));
  await caso("H9-01",async()=>{
    const r = await leer(), [f] = r.filas;
    assert.deepEqual(ids(r),[uid(2501)]);
    assert.equal(r.corte,"2026-06-15");
    assert.deepEqual([f.dias,f.origen,r.resumen.diasMinimos],[5,"envio",5]);
    assert.equal(Date.parse(f.desde),Date.parse("2026-06-10T18:00:00Z"));
    ctx.enlaces.push(["seguimiento",f.url,p=>p.getByText(f.folio,{exact:true}).first(),vendedor]);
    return {folio:f.folio,dias:f.dias,origen:f.origen};
  });
  await caso("H9-02",async()=>{
    for (const TZ of ["Asia/Tokyo","America/Tijuana"]) {
      const anterior = process.env.TZ;
      try {
        process.env.TZ = TZ;
        assert.deepEqual(ids(await leer({diasMinimos:5})),[uid(2501)]);
        assert.deepEqual(ids(await leer({diasMinimos:4})),[uid(2501),uid(2502)]);
      } finally {
        if (anterior===undefined) delete process.env.TZ; else process.env.TZ=anterior;
      }
    }
    return {excluida:"12:01",zonas:2};
  });
  await caso("H9-03",async()=>{
    await foto(ctx,cotizacion(2503,a,null,{prospecto:true}));
    const r = await leer(), f = r.filas[1];
    assert.deepEqual(ids(r),[uid(2501),uid(2503)]);
    assert.deepEqual([f.dias,f.origen],[14,"creacion"]);
    return {dias:f.dias,origen:f.origen,prioridad:r.filas[0].origen};
  });
  await caso("H9-04",async()=>{
    await foto(ctx,cotizacion(2504,a,limite,{estado:"Aceptada"})+cotizacion(2505,a,limite,{borrada:true}));
    const r = await leer();
    assert.deepEqual(ids(r),[uid(2501),uid(2503)]);
    return {excluidas:["aceptada","eliminada"],vigentes:r.total};
  });
  await caso("H9-05",async()=>{
    const p = await leer({segmento:"prospectos"}), c = await leer({segmento:"clientes"});
    assert.deepEqual(ids(p),[uid(2503)]);
    assert.deepEqual(ids(c),[uid(2501)]);
    assert.equal(c.filas[0].segmento,"clientes");
    assert.equal(p.filas[0].segmento,"prospectos");
    return {clientes:c.total,prospectos:p.total};
  });
  await caso("H9-06",async()=>{
    await foto(ctx,oportunidad(2511,a)+oportunidad(2512,b)+
      cotizacion(2506,a,limite,{kam:b,op:2511})+cotizacion(2507,b,limite,{kam:a,op:2512})+
      cotizacion(2508,a,limite,{kam:a,op:2512}));
    const mias = await leer({mios:true}), suyas = await leer({mios:true},segundo);
    assert.deepEqual(ids(mias),[uid(2501),uid(2506),uid(2503)]);
    assert.deepEqual(ids(suyas),[uid(2507)]);
    const f = mias.filas[1];
    assert.deepEqual([f.oportunidad,f.kam,f.responsable],[uid(2511),b,a]);
    assert.deepEqual(ids(await leer({responsable:b},equipo)),ids(suyas));
    await ventas.leer(h9,{...pendientes,responsable:b},{error:"MCP_ACCESO"});
    await precio.leer(h9,pendientes,{error:"MCP_ACCESO"});
    const op = await call("lc","/rest/v1/crm_oportunidades?select=id&id=eq."+f.oportunidad,{token:vendedor.sesion.access_token});
    assert.deepEqual(op.data,[{id:f.oportunidad}]);
    return {propias:mias.total,delOtro:suyas.total,kamDistinto:f.kam!==f.responsable};
  });
  await caso("H9-07",async()=>{
    const ns = Array.from({length:11},(_,i)=>2520+i);
    await foto(ctx,ns.map(n=>cotizacion(n,gerente.sesion.user.id)).join("\n"));
    const r = await leer({mios:true},equipo);
    assert.equal(r.total,11);
    assert.equal(r.filas.length,10);
    const t = await leer({mios:true,cursor:r.siguienteCursor},equipo);
    assert.equal(t.siguienteCursor,null);
    assert.deepEqual([...ids(r),...ids(t)],ns.map(uid));
    return {paginas:[r.filas.length,t.filas.length],total:r.total};
  });
  await caso("H9-08",async()=>{
    await foto(ctx,solicitud(2541,a,e)+solicitud(2542,b,null,2512)+
      cotizacion(2551,a,null,{estado:"Borrador",solicitud:2541,op:2511}));
    const r = await ventas.leer(h9,pricing), [f] = r.filas;
    assert.deepEqual(ids(r),[uid(2541)]);
    assert.deepEqual([f.estado,f.version,f.cotizacion],["por_cotizar",2,null]);
    assert.deepEqual(ids(await precio.leer(h9,pricing)),[f.id]);
    assert.deepEqual(ids(await segundo.leer(h9,pricing)),[uid(2542)]);
    await precio.leer(h9,{...pricing,solicitud:uid(2542)},{error:"MCP_ACCESO"});
    return {estado:f.estado,version:f.version,asignada:f.asignada===e};
  });
  await caso("H9-09",async()=>{
    await foto(ctx,cotizacion(2552,a,null,{estado:"Borrador",solicitud:2541,op:2511,creacion:limite}));
    const p = {...pricing,solicitud:uid(2541)};
    assert.deepEqual(ids(await ventas.leer(h9,pricing)),[]);
    const [f] = (await ventas.leer(h9,p)).filas;
    assert.equal(f.estado,"cotizada");
    assert.equal(f.cotizacion,uid(2552));
    assert.equal((await precio.leer(h9,p)).filas[0].cotizacion,null);
    const [{estado}] = await db`SELECT estado FROM public.crm_solicitudes_pricing WHERE id=${uid(2541)}`;
    assert.equal(estado,"respondida");
    return {persistida:estado,derivada:f.estado};
  });
  await caso("H9-10",async()=>{
    await foto(ctx,solicitud(2543,a,e)+solicitud(2544,a,e,2511,"cancelada")+
      cotizacion(2553,a,null,{estado:"Archivada",solicitud:2543,op:2511,creacion:limite})+
      cotizacion(2554,a,null,{estado:"Borrador",solicitud:2543,op:2511,creacion:limite,borrada:true}));
    const r = await precio.leer(h9,pricing);
    assert.deepEqual(ids(r),[uid(2543)]);
    assert.equal(r.filas[0].estado,"por_cotizar");
    assert.deepEqual(ids(await ventas.leer(h9,pricing)),[uid(2543)]);
    const [f] = r.filas;
    ctx.enlaces.push(["pricing",f.url,p=>p.getByText(f.folio,{exact:true}).first(),asignado]);
    return {pendiente:f.folio,canceladas:0};
  });
  await cruces(ctx,ventas,a);
  for(const lector of [ventas,segundo,precio,equipo]) await lector.revocar();
}

async function cruces(ctx,ventas,creador) {
  ctx.caso = "preparacion";
  const c = await conexion(ctx,ctx.admin), db = ctx.verificar.db.lc;
  await c.habilitar([h7,h8]);
  const id = uid(2580), token = ctx.admin.sesion.access_token;
  let embarque;
  await ctx.probar("X09",async()=>{
    await foto(ctx,convertir(creador));
    const seguimiento = async ()=>(await ventas.leer(h9,pendientes)).filas.some(x=>x.id===id);
    assert(await seguimiento());
    const {status,data} = await call("lc","/rest/v1/rpc/aceptar_cotizacion_version",{
      token,method:"POST",body:{p_cotizacion_id:id},
    });
    assert.equal(status,200,data?.message);
    assert.equal(data.version_aceptada,1);
    const filas = await db`SELECT id,estado FROM public.embarques WHERE cotizacion_id=${id} AND deleted_at IS NULL`;
    assert.equal(filas.length,1,"La aceptación debe generar un único borrador");
    embarque = filas[0].id;
    assert.equal(filas[0].estado,"Borrador");
    assert.equal(await seguimiento(),false);
    const activos = new Set();
    let cursor,total;
    do {
      const r = await c.leer(h7,cursor ? {soloAlertas:false,cursor} : {soloAlertas:false});
      total ??= r.total;
      assert.equal(r.total,total);
      for(const f of r.filas) {
        assert(!activos.has(f.id));
        activos.add(f.id);
      }
      cursor = r.siguienteCursor;
    } while(cursor);
    assert.equal(activos.size,total);
    assert(!activos.has(embarque));
    await c.leer(h7,{embarque},{error:"MCP_ACCESO"});
    return {version:data.version_aceptada,estado:filas[0].estado,pendiente:false,enTransito:false};
  });
  await ctx.probar("X10",async()=>{
    const cotizada = ()=>db`SELECT c.estado,c.version,c.version_aceptada,c.subtotal,k.costo_total,k.costo_unitario
      FROM public.cotizaciones c JOIN public.cotizacion_costos k ON k.cotizacion_id=c.id WHERE c.id=${id}`;
    const base = await cotizada();
    assert.equal(base.length,1);
    assert.equal(Number(base[0].costo_total),12000);
    const costos = await db`SELECT id,monto FROM public.conceptos_costo WHERE embarque_id=${embarque} AND deleted_at IS NULL`;
    assert.equal(costos.length,1);
    assert.equal(Number(costos[0].monto),12000);
    const {status,data} = await call("lc","/rest/v1/conceptos_costo?id=eq."+costos[0].id+"&select=monto",{
      token,method:"PATCH",body:{monto:13000},headers:{Prefer:"return=representation"},
    });
    assert.equal(status,200,data?.message);
    assert.deepEqual(data,[{monto:13000}]);
    const [r] = (await c.leer(h8,{embarque})).filas;
    assert.equal(r.cotizacion,id);
    assert.equal(r.columnas.length,1);
    const [x] = r.columnas;
    assert.deepEqual([x.cotizado,x.ajustado,x.presupuesto,x.cambioOperativo].map(Number),[12000,12000,13000,1000]);
    assert.deepEqual(await cotizada(),base);
    return {aceptado:x.cotizado,presupuesto:x.presupuesto,diferencia:x.cambioOperativo,renglones:r.columnas.length};
  });
  await c.revocar();
}
