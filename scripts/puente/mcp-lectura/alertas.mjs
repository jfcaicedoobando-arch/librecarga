import assert from "node:assert/strict";
import { call } from "../local-fixtures.mjs";
import { conexion } from "./cliente.mjs";
import { persona } from "./semilla.mjs";
import { cliente, foto, org, uid } from "./semilla01.mjs";

export const h7 = "lc_alertas_embarques", h8 = "lc_margen_embarque", h9 = "lc_seguimiento_comercial";
export const detalleDoc = {embarque:uid(2007)};

export async function enJunio(ctx, fn) {
  const db = ctx.verificar.db.lc;
  const [{original}] = await db`SELECT pg_get_functiondef('mcp_privado.ahora()'::regprocedure) original
    WHERE EXISTS(SELECT FROM puente_test.migrations)`;
  try {
    await db.unsafe(`CREATE OR REPLACE FUNCTION mcp_privado.ahora() RETURNS timestamptz LANGUAGE sql STABLE
      SET search_path='' AS $$ SELECT timestamptz '2026-06-15 12:00-06' $$`);
    return await fn();
  } finally { await db.unsafe(original); }
}

export function embarque(persona,n,estado="En Tránsito",eta="2026-06-17",evento) {
  const correo = persona.sesion.user.email;
  assert.match(correo,/^[a-z0-9-]+@puente\.example\.test$/);
  return `INSERT INTO public.embarques(id,organization_id,cliente_id,cliente_nombre,expediente,modo,tipo,estado,eta,operador,fecha_creacion)
    VALUES('${uid(n)}','${org}','${cliente}','Prueba','ELLAB${n}','Terrestre','Nacional','${estado}',
     '${eta}','${correo}','2026-06-01 14:00-06');
    ${evento?`INSERT INTO public.eventos_embarque(organization_id,embarque_id,tipo,fecha)
      VALUES('${org}','${uid(n)}','Otro','2026-06-${evento}-06');`:""}`;
}
export const documento = (n,k,eliminado=false)=>`INSERT INTO public.documentos_embarque(id,organization_id,embarque_id,nombre,deleted_at)
    VALUES('${uid(20000+k)}','${org}','${uid(n)}','Documento QA ${k}',${eliminado?"now()":"NULL"});`;
const demora = n=>`INSERT INTO public.conceptos_costo(id,organization_id,embarque_id,concepto,monto,autorizacion_estado)
    VALUES('${uid(30000+n)}','${org}','${uid(n)}','Demora de laboratorio',999.75,'pendiente');`;

async function preparar(ctx,op,otro) {
  const lejos = "2026-07-05", cerca = "2026-06-16";
  const viaje = (n,event,eta)=>embarque(op,n,"En Tránsito",eta,event);
  await foto(ctx,viaje(2001,"14 23:59")+viaje(2002,"15 00:00")+
    viaje(2003,"09 09:00",lejos)+viaje(2004,"08 09:00",lejos)+viaje(2005,null,lejos)+
    embarque(op,2006,"Arribo")+embarque(op,2007,"Arribo")+documento(2007,1)+documento(2007,2)+documento(2007,3,true)+
    embarque(op,2008,"En Aduana")+demora(2008)+embarque(op,2009,"Entregado")+documento(2009,4)+
    viaje(2010,"13 21:00",cerca)+documento(2010,5)+demora(2010)+embarque(op,2011,"Arribo",cerca)+documento(2011,6)+
    embarque(otro,2012,"Arribo")+documento(2012,7)+embarque(op,2013,"Cancelado")+
    `UPDATE public.embarques SET modo='Marítimo',tipo_servicio='FCL',tipo_carga='Carga General',
       cerrado_at='2026-06-11 12:00-06',reabierto_at='2026-06-14 12:00-06' WHERE id='${uid(2009)}';
     INSERT INTO public.embarque_contenedores(id,organization_id,embarque_id,numero_contenedor,
       peso_kg,volumen_m3,fecha_descarga)
       VALUES('${uid(52009)}','${org}','${uid(2009)}','LABU0000009',200,4,'2026-06-12');
     INSERT INTO public.embarques(id,organization_id,cliente_id,cliente_nombre,expediente,modo,tipo,estado,eta,operador)
      SELECT ('91681000-0000-4000-8000-'||lpad((2100+i)::text,12,'0'))::uuid,'${org}','${cliente}',
        'Prueba','ELLAB'||(2100+i),'Terrestre','Nacional','Confirmado','2026-07-16','${op.sesion.user.email}'
      FROM generate_series(1,201) i;`);
}

export async function alertas(ctx) {
  const op = await persona("qa-operaciones-a","coordinador_logistico"), otro = await persona("qa-operaciones-b","coordinador_logistico");
  ctx.op = op;
  const a = await conexion(ctx,op), b = await conexion(ctx,otro);
  await a.habilitar([h7]);await b.habilitar([h7]);
  await preparar(ctx,op,otro);
  const caso = ctx.probar, db = ctx.verificar.db.lc;
  const consultar = p=>a.leer(h7,p);
  const detalle = async n=>{
    const r = await consultar({embarque:uid(n)});
    assert.equal(r.corte,"2026-06-15");
    assert.equal(r.total,1);
    assert.equal(r.filas[0].id,uid(n));
    return r.filas[0];
  };
  await caso("H7-01",async()=>{
    const f = await detalle(2001);
    assert.deepEqual(f.motivos,["prearribo"]);
    assert.equal(f.diasSinSeguimiento,1);
    return {eta:f.eta,motivos:f.motivos};
  });
  await caso("H7-02",async()=>{
    const f = await detalle(2002);
    assert.deepEqual(f.motivos,[]);
    assert.equal(f.diasSinSeguimiento,0);
    return {eta:f.eta,dias:0,motivos:f.motivos};
  });
  await caso("H7-03",async()=>{
    const x = await detalle(2003), y = await detalle(2004);
    assert.deepEqual([x.diasSinSeguimiento,x.motivos,y.diasSinSeguimiento,y.motivos],[6,[],7,["sin_seguimiento"]]);
    return {seis:x.motivos,siete:y.motivos};
  });
  await caso("H7-04",async()=>{
    const x = await detalle(2005), y = await detalle(2006);
    assert.equal(x.diasSinSeguimiento,null);
    assert.deepEqual([x.motivos,y.motivos],[["sin_seguimiento"],[]]);
    return {transito:x.motivos,arribo:y.motivos};
  });
  await caso("H7-05",async()=>{
    const f = await detalle(2007);
    assert.deepEqual(f.documentos,[uid(20001),uid(20002)]);
    assert.equal(f.faltantes,2);
    assert.equal(new URL(f.url).searchParams.get("tab"),"documentos");
    ctx.enlaces.push(["embarque",f.url,p=>p.getByText("Documento QA 1",{exact:true}).first(),op]);
    return {id:f.id,documentos:f.documentos,url:f.url};
  });
  await caso("H7-06",async()=>{
    const f = await detalle(2008);
    assert.equal(f.responsable,op.sesion.user.id);
    assert.equal(f.demorasPendientes,1);
    const [{estado}] = await db`SELECT autorizacion_estado estado FROM public.conceptos_costo WHERE id=${uid(32008)}`;
    assert.equal(estado,"pendiente");
    return {id:f.id,pendientes:1,estado};
  });
  await caso("H7-07",async()=>{
    const f = await detalle(2009);
    const {status,data} = await call("lc","/rest/v1/rpc/validar_cierre_embarque",{
      token:op.sesion.access_token,method:"POST",body:{p_embarque_id:f.id},
    });
    assert.equal(status,200);
    const reglas = data.checks.filter(c=>!c.ok).map(c=>c.regla).sort();
    assert(reglas.includes("docs_completos"));
    assert(reglas.includes("contenedores_fechas_completas"));
    assert(f.motivos.includes("reapertura"));
    assert.deepEqual(f.fechasContenedor,[{id:uid(52009),faltaDescarga:false,faltaDevolucion:true}]);
    assert.deepEqual(f.bloqueos,reglas);
    assert.equal((await consultar({soloSinBloqueosCierre:true})).total,0);
    return {id:f.id,bloqueos:reglas};
  });
  await caso("H7-08",async()=>{
    const p = {horizonteDias:1};
    const r = await consultar(p);
    assert.deepEqual(r.resumen,{expedientes:2,alertas:4,activos:2});
    assert.deepEqual(r.filas.map(f=>[f.id,f.motivos.length]),[[uid(2010),3],[uid(2011),1]]);
    assert.deepEqual(r,await consultar(p));
    return r.resumen;
  });
  await caso("H7-09",async()=>{
    const p = {estado:"Confirmado",soloAlertas:false};
    const ids = [];
    let cursor,paginas=0;
    do {
      const r = await consultar({...p,cursor});
      assert.equal(r.total,201);
      ids.push(...r.filas.map(f=>f.id));
      cursor = r.siguienteCursor;
      paginas++;
    } while(cursor && paginas<4);
    assert.equal(paginas,3);
    assert.equal(cursor,null);
    assert.deepEqual(ids,Array.from({length:201},(_,i)=>uid(2101+i)));
    return {paginas,unicos:new Set(ids).size};
  });
  await caso("H7-10",async()=>{
    const aa = await consultar({}), bb = await b.leer(h7,{});
    assert(aa.filas.length>0 && aa.filas.every(f=>f.responsable===op.sesion.user.id));
    assert.deepEqual(bb.filas.map(f=>f.id),[uid(2012)]);
    await a.leer(h7,{embarque:uid(2012)},{error:"MCP_ACCESO"});
    await a.leer(h7,{sinResponsableActivo:true},{error:"MCP_ACCESO"});
    await b.leer(h7,{responsable:op.sesion.user.id},{error:"MCP_ACCESO"});
    await a.leer(h8,{embarque:uid(2008)},{rpc:-32602});
    assert(!/999\.75|importe|utilidad|margen_pct|@puente\.example\.test|"(?:costo|totalMxn)"/i.test(JSON.stringify(aa)));
    return {propios:aa.total,otraAsignacion:bb.total,sinImportes:true};
  });
  await a.revocar();await b.revocar();
}
