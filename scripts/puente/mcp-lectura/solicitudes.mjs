import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { cuentaA, cuentaB, persona } from "./semilla.mjs";
import { bancos, cobro, factura, foto, h1, h3, linea, movimiento, org, uid } from "./semilla01.mjs";
import { conexion } from "./cliente.mjs";
import { address } from "../local-fixtures.mjs";
import { erp } from "./servidor.mjs";

function historial(c,n,cantidad=1,cuenta=cuentaA) {
  return `INSERT INTO public.mcp_solicitudes(id,acceso,org,persona,cuenta,clave,datos,resumen,version,creada,vence)
    SELECT ('91681000-0000-4000-8000-'||lpad((${n}+i)::text,12,'0'))::uuid,'${c.id}','${org}','${c.usuario.sesion.user.id}',
    '${cuenta}',gen_random_uuid(),'{"accion":"aclarar"}','{"accion":"aclarar","fecha":"2026-10-05"}',
    repeat('a',64),now()-interval '2 days',now()-interval '2 days'+interval '30 minutes'
    FROM generate_series(0,${cantidad-1}) i;`;
}

// El laboratorio crea la propuesta por la función del servidor, separada de la lectura bajo observación.
async function proponer(ctx,c,i,datos={}) {
  const db = ctx.verificar.db.lc;
  const pedido = { accion:"aclarar",linea:linea(317,i),motivo:"Validar documentación de la operación",clave:randomUUID(),...datos };
  await ctx.limitar(c.usuario.sesion.user.id);
  const [{solicitud:s}] = await db`SELECT public.mcp_servicio(k.huella,'preparar',${db.json(pedido)}) solicitud
     FROM public.mcp_accesos k WHERE k.id=${c.id} AND k.org=${org} AND k.preparar`;
  assert(s?.id,s?.error);
  return s;
}

const resolver = (c,s,accion,motivo) => erp(c.usuario,accion,{cuenta:cuentaA,id:s.id,version:s.version,motivo});

export async function solicitudes(ctx,c) {
  const caso = ctx.probar, db = ctx.verificar.db.lc;
  const leer = filtros=>c.leer(h3,filtros);
  const propia = async(id,filtros={})=>(await leer(filtros)).filas.find(f=>f.id===id);
  const nueva = async(usuario=ctx.admin)=>{
    const k = await conexion(ctx,usuario,"preparacion");
    await k.habilitar([h3]);
    return k;
  };
  await caso("H3-01",async()=>{
    await foto(ctx,historial(c,700,50)+historial(c,750,1,bancos[1]));
    const a = await leer(), b = await leer({cursor:a.siguienteCursor});
    assert.deepEqual([a.filas.length,b.filas.length,b.siguienteCursor],[50,1,null]);
    assert.deepEqual([...a.filas,...b.filas].map(q=>q.id).sort(),Array.from({length:51},(_,i)=>uid(700+i)));
    return { paginas:[50,1], unicas:a.total };
  });
  await caso("H3-02",async()=>{
    const b = await nueva(), d = await nueva(await persona("qa-contador","contador"));
    await foto(ctx,historial(b,751)+historial(d,752));
    assert.deepEqual((await b.leer(h3)).filas.map(f=>f.id),[uid(751)]);
    assert.deepEqual((await d.leer(h3)).filas.map(f=>f.id),[uid(752)]);
    assert.deepEqual((await leer({cuenta:bancos[1]})).filas.map(f=>f.id),[uid(750)]);
    const a = await leer({cuenta:cuentaA});
    assert.equal(a.total,50);
    await c.leer(h3,{cuenta:cuentaB},{error:"MCP_ACCESO"});
    await b.revocar(); await d.revocar();
    return { porConexion:[51,1,1], cuentaA:a.total, filtroOtraEmpresa:"denegado" };
  });
  await caso("H3-03",async()=>{
    const fecha = "2026-10-05", filtros = {inicio:fecha,fin:fecha};
    await foto(ctx,`UPDATE public.mcp_solicitudes SET creada='2026-10-05 10:00-06',vence='2026-10-05 10:30-06'
      WHERE id='${uid(700)}';`);
    const reloj = min=>db.unsafe(`CREATE OR REPLACE FUNCTION mcp_privado.ahora() RETURNS timestamptz LANGUAGE sql STABLE
       SET search_path='' AS $$ SELECT timestamptz '2026-10-05 10:${min}-06' $$`);
    const [{original}] = await db`SELECT pg_get_functiondef('mcp_privado.ahora()'::regprocedure) original`;
    try {
      await reloj(29);
      const antes = await propia(uid(700),filtros);
      assert(antes.porVencer && antes.estado==="pendiente");
      await reloj(30);
      const despues = await propia(uid(700),filtros);
      assert(!despues.porVencer && despues.estado==="vencida");
      return { a1029:antes.estado,a1030:despues.estado };
    } finally { await db.unsafe(original); }
  });
  await caso("H3-04",async()=>{
    const k = await nueva();
    await foto(ctx,historial(k,753)+`UPDATE public.mcp_accesos SET vence=now()+interval '8 minutes' WHERE id='${k.id}';
      UPDATE public.mcp_solicitudes SET creada=now(),vence=now()+interval '30 minutes' WHERE id='${uid(753)}';`);
    const [s] = (await k.leer(h3)).filas;
    const minutos = (Date.parse(s.vence)-Date.parse(s.creada))/60000;
    assert(s.porVencer && minutos===8);
    await foto(ctx,`UPDATE public.mcp_accesos SET creado=now()-interval '10 minutes',vence=now()-interval '1 second' WHERE id='${k.id}';`);
    await k.leer(h3,{},{http:401});
    await k.revocar();
    return { minutos, despues:401 };
  });
  await caso("H3-05",async()=>{
    const antes = await nueva();
    await foto(ctx,historial(antes,754,2)+`UPDATE public.mcp_solicitudes SET acuse='{"estado":"rechazada"}' WHERE id='${uid(754)}';
      UPDATE public.mcp_solicitudes SET creada=now(),vence=now()+interval '30 minutes' WHERE id='${uid(755)}';`);
    const previas = await antes.leer(h3);
    assert(previas.filas.some(f=>f.acuse) && previas.filas.some(f=>f.estado==="pendiente"));
    await antes.revocar();
    await antes.leer(h3,{},{http:401});
    const despues = await nueva();
    assert.notEqual(antes.id,despues.id);
    assert.equal((await despues.leer(h3)).total,0);
    await despues.revocar();
    return { anteriores:2, heredadas:0 };
  });
  await caso("H3-06",async()=>{
    const a = await proponer(ctx,c,1), b = await proponer(ctx,c,2);
    await resolver(c,a,"devolver","Falta la referencia");
    await resolver(c,b,"rechazar","No corresponde al depósito");
    const d = await propia(a.id,{estado:"devuelta"}), r = await propia(b.id,{estado:"rechazada"});
    assert.deepEqual([d.motivo,r.motivo],["Falta la referencia","No corresponde al depósito"]);
    assert.equal(d.acuse,a.id);
    assert.equal(r.acuse,b.id);
    return { resultados:[d.estado,r.estado],motivosVisibles:2 };
  });
  await caso("H3-07",async()=>{
    await foto(ctx,movimiento(ctx,uid(760),linea(317,3),1000,0));
    const s = await proponer(ctx,c,3,{accion:"vincular",destino:uid(760)});
    const f = await propia(s.id);
    let decisiones = 0, status;
    const captura = await ctx.visitar(ctx.admin,f.url,1280,"decision",async page=>{
      const boton = page.getByRole("button",{name:"Vincular movimiento existente",exact:true});
      await boton.waitFor();
      await page.getByLabel("Motivo de tu decisión").fill("Coincide el movimiento del laboratorio");
      await page.getByRole("checkbox",{name:/Revisé la evidencia/}).check();
      await page.route("**/rest/v1/rpc/mcp_erp",async route=>{
        const req = route.request();
        if(req.method()!=="POST" || req.postDataJSON()?.p_accion!=="aprobar") return route.fallback();
        status = await route.fetch({ url:address("lc")+"/rest/v1/rpc/mcp_erp",maxRedirects:0 })
          .then(res=>res.status(),()=>0);
        decisiones++;
        await route.abort("failed");
      });
      await Promise.all([page.waitForEvent("requestfailed",r=>r.url().endsWith("/rpc/mcp_erp")),boton.click()]);
    });
    assert.equal(status,200);
    const recuperada = await propia(s.id,{estado:"registrada"});
    assert.equal(recuperada.acuse,s.id);
    const detalle = await c.leer("lc_estado",{id:s.id});
    assert.equal(detalle.acuse.solicitud,s.id);
    const [r] = await db`SELECT count(*)::int vinculados FROM public.banco_aplicaciones
      WHERE evidencia_id=${linea(317,3)} AND movimiento_id=${uid(760)}`;
    assert.deepEqual([decisiones,r.vinculados],[1,1]);
    ctx.aprobada = recuperada;
    return { decisiones, aplicaciones:r.vinculados, estado:recuperada.estado, captura };
  });
  await caso("H3-08",async()=>{
    await foto(ctx,historial(c,761)+`UPDATE public.mcp_solicitudes SET datos='{"accion":"factura_proveedor"}',
      resumen='{"accion":"factura_proveedor","fecha":"2026-10-05"}',acuse='{"estado":"rechazada"}',
      creada=now()-interval '10 minutes',vence=now()+interval '20 minutes' WHERE id='${uid(761)}';`);
    const f = await propia(uid(761),{estado:"rechazada"});
    assert.equal(new URL(f.url).searchParams.get("ag06"),f.id);
    assert.equal(new URL(ctx.aprobada.url).searchParams.get("mcp"),ctx.aprobada.id);
    const compras = await ctx.visitar(ctx.admin,f.url,1280,"compras",async page=>{
      await page.getByText(/Propuesta MCP de captura · rechazada/).waitFor();
    });
    const tesoreria = await ctx.visitar(ctx.admin,ctx.aprobada.url,360,"tesoreria",async page=>{
      await page.getByText("Propuesta registrada en LibreCarga").first().waitFor();
      await page.getByText(/Coincide el movimiento del laboratorio/).first().waitFor();
    });
    return { compras,tesoreria };
  });
  await caso("H3-09",async()=>{
    const id = uid(762);
    await foto(ctx,movimiento(ctx,uid(763),linea(317,2),1000)+`INSERT INTO public.ag19_depositos(id,organization_id,autor,acceso,clave,linea,cuenta,pedido,originales,resumen,confirmado,acuse,aviso)
      VALUES('${id}','${org}','${c.usuario.sesion.user.id}','${c.id}',gen_random_uuid(),'${linea(317,2)}','${cuentaA}',
       '{}','[]','{"fecha":"2026-10-05","cuenta":"${cuentaA}","linea":"${linea(317,2)}"}',now(),
       (SELECT jsonb_build_object('movimiento',movimiento_id,'aplicacion',id)
         FROM public.banco_aplicaciones WHERE movimiento_id='${uid(763)}'),'documento-local');`);
    const h = await propia(id,{familia:"historica"});
    assert.equal(h.lector,"lc_estado_deposito_historico");
    assert.equal(h.acuse,id);
    const o = await propia(ctx.aprobada.id,{familia:"ordinaria",estado:"registrada"});
    assert.equal(o.lector,"lc_estado");
    for (const f of [h,o]) {
      const r = await c.leer(f.lector,{id:f.id});
      assert.equal(r.id,f.acuse);
      if(f.familia==="historica") {
        const [ap] = await db`SELECT id FROM public.banco_aplicaciones WHERE movimiento_id=${uid(763)}`;
        assert.deepEqual(r.acuse,{movimiento:uid(763),aplicacion:ap.id});
      } else assert.equal(r.acuse.solicitud,f.acuse);
    }
    return { lectores:[h.lector,o.lector], acuses:[h.acuse,o.acuse] };
  });
  await caso("H3-10",async()=>{
    const id = uid(764), pago = uid(765), original = uid(766);
    await foto(ctx,factura(767,"2026-10-05")+cobro(765,767,"2026-10-05",1000,"Timbrado")+
      `UPDATE public.pagos_factura SET uuid_rep='${original}',facturapi_rep_id='rep-qa' WHERE id='${pago}';
       INSERT INTO public.mcp_propuestas_rep(id,acceso,organization_id,pago_id,cuenta,original,clave,revision,version_pago,version_banco,creado,vence)
       SELECT '${id}','${c.id}','${org}',id,'${cuentaA}','${original}',gen_random_uuid(),repeat('b',64),updated_at,
         repeat('c',64),now()-interval '1 hour',now()-interval '30 minutes' FROM public.pagos_factura WHERE id='${pago}';
       INSERT INTO public.sustituciones_rep(organization_id,pago_id,version_pago,original,proveedor_original,respaldo_original,revision,actor,fase,propuesta_mcp)
       SELECT '${org}',id,updated_at,'${original}','rep-qa','ruta-laboratorio',repeat('b',64),'${c.usuario.sesion.user.id}',
         'emitiendo','${id}' FROM public.pagos_factura WHERE id='${pago}';`);
    const f = await propia(id,{familia:"rep"});
    assert.deepEqual([f.estado,f.fase],["en_tramite","emitiendo"]);
    const r = await c.leer(f.lector,{solicitud:id,cuenta:cuentaA,original});
    assert.equal(r.fase,f.fase);
    assert.equal(ctx.informe.red.pac,0);
    return { estado:f.estado, fase:r.fase, llamadasPAC:0 };
  });
  await caso("X02",async()=>{
    const consultar = async()=> (await c.leer(h1,{mes:"2026-10",cuenta:cuentaA})).filas.find(f=>f.id===linea(317,4));
    const antes = await consultar();
    const s = await proponer(ctx,c,4,{accion:"clasificar",cuenta:cuentaA,statementId:uid(317),version:1,
      naturaleza:"Préstamo",soporte:"Otro"});
    await resolver(c,s,"devolver","Revisar el soporte antes de confirmar");
    const f = await propia(s.id,{estado:"devuelta"});
    assert.equal(f.acuse,s.id);
    assert.equal(f.motivo,undefined);
    assert.deepEqual(await consultar(),antes);
    return { acuse:f.estado, naturaleza:antes.naturaleza, saldo:antes.remanente };
  });
}
