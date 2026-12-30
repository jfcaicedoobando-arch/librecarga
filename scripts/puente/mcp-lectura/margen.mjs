import assert from "node:assert/strict";
import { call } from "../local-fixtures.mjs";
import { conexion } from "./cliente.mjs";
import { persona } from "./semilla.mjs";
import { cliente, factura, foto, org, uid } from "./semilla01.mjs";
import { compra } from "./cartera.mjs";
import { detalleDoc, embarque, h7,h8 } from "./alertas.mjs";

export const muestraMargen = {embarque:uid(2401)};
const costoId = n=>uid(n+4000);
const facturaId = n=>uid(n+5000);
const compraId = n=>uid(n+6000);
const cotId = n=>uid(n+7000);
const fecha = "2026-02-11";

function costo(n,monto,moneda="MXN",k=n) {
  return `INSERT INTO public.conceptos_costo(id,organization_id,embarque_id,concepto,monto,moneda,proveedor_id)
    VALUES('${costoId(k)}','${org}','${uid(n)}','Flete',${monto},'${moneda}','${uid(803)}');`;
}
function gasto(n,monto,estado="Vigente",k=n,moneda="MXN",linea=n) {
  return compra(k+6000,uid(803),monto,"2026-03-28",estado)+
    `UPDATE public.proveedor_facturas SET embarque_id='${uid(n)}',moneda='${moneda}' WHERE id='${compraId(k)}';
     INSERT INTO public.proveedor_facturas_conceptos(organization_id,proveedor_factura_id,concepto_costo_id,descripcion,cantidad,monto)
     VALUES('${org}','${compraId(k)}','${costoId(linea)}','Flete',1,${monto});`;
}
function ingreso(n,monto=20000) {
  return factura(n+5000,fecha)+
    `UPDATE public.facturas SET embarque_id='${uid(n)}',subtotal=${monto},total=${monto} WHERE id='${facturaId(n)}';
     INSERT INTO public.conceptos_venta(organization_id,embarque_id,descripcion,cantidad,precio_unitario,total,estado_facturacion)
     VALUES('${org}','${uid(n)}','Flete',1,${monto},${monto},'facturado');`;
}
function credito(n,monto,linea,completo=true) {
  const conceptos = completo?[{cantidad:1,precio_unitario:monto,concepto_factura_id:linea}]:[];
  return `INSERT INTO public.factura_notas_credito(organization_id,factura_id,folio,monto,estado,conceptos)
    VALUES('${org}','${facturaId(n)}','NC-${n}',${monto},'Aplicada','${JSON.stringify(conceptos)}');`;
}
function aceptada(n,actual) {
  return `INSERT INTO public.cotizaciones(id,organization_id,cliente_id,folio,modo,tipo,estado,version,version_aceptada,
    subtotal,moneda,fecha_aceptacion,embarque_id)
    VALUES('${cotId(n)}','${org}','${cliente}','ELQA${n}','Terrestre','Nacional','Aceptada',${actual},1,20000,'MXN',
      '2026-02-01','${uid(n)}');
    INSERT INTO public.cotizacion_costos(id,organization_id,cotizacion_id,concepto,moneda,cantidad,costo_unitario)
      VALUES('${uid(n+8000)}','${org}','${cotId(n)}','Flete','MXN',1,${actual===1?12000:99999});
    UPDATE public.embarques SET cotizacion_id='${cotId(n)}',tarifa_decision='refrescada',
      tarifa_delta_jsonb='{"costos_refrescados":[{"concepto":"Flete","moneda":"MXN","monto_actual":13000}]}'
      WHERE id='${uid(n)}';`+
    (actual===1?"":`INSERT INTO public.cotizacion_costos_historico(
      organization_id,cotizacion_id,version,origen_costo_id,concepto,moneda,cantidad,costo_unitario,costo_total)
      VALUES('${org}','${cotId(n)}',1,'${uid(n+8000)}','Flete','MXN',1,12000,12000);`);
}

function preparar(ctx) {
  return Array.from({length:11},(_,i)=>embarque(ctx.op,2401+i,"Arribo")).join("\n")+
    costo(2401,13000)+aceptada(2401,1)+gasto(2401,15000)+ingreso(2401)+
    costo(2402,4500)+ingreso(2402)+
    costo(2403,800)+gasto(2403,800)+gasto(2403,300,"Cancelada",2499)+ingreso(2403)+
    costo(2404,120)+gasto(2404,120)+ingreso(2404)+
    `INSERT INTO public.seguros_embarque(organization_id,embarque_id,aseguradora,numero_poliza,prima,moneda,
        vigencia_desde,vigencia_hasta,proveedor_factura_id)
      VALUES('${org}','${uid(2404)}','Seguros QA','QA-1',120,'MXN','2026-01-01','2026-12-31','${compraId(2404)}');`+
    costo(2405,100)+gasto(2405,100)+costo(2406,100)+gasto(2406,100)+ingreso(2405,1000)+
    `INSERT INTO public.conceptos_factura(id,organization_id,factura_id,embarque_id,descripcion,precio_unitario,total)
      VALUES('${uid(2501)}','${org}','${facturaId(2405)}','${uid(2405)}','A',600,600),
            ('${uid(2502)}','${org}','${facturaId(2405)}','${uid(2406)}','B',400,400);`+
    credito(2405,40,uid(2501))+
    costo(2407,100)+costo(2407,200,"USD",2498)+gasto(2407,100)+gasto(2407,200,"Vigente",2498,"USD",2498)+ingreso(2407)+
    costo(2408,10)+gasto(2408,10)+ingreso(2408,0)+
    costo(2409,10)+gasto(2409,10)+ingreso(2409,80)+
    `INSERT INTO public.conceptos_factura(id,organization_id,factura_id,embarque_id,descripcion,precio_unitario,total)
      VALUES('${uid(2503)}','${org}','${facturaId(2409)}','${uid(2409)}','Saldo histórico',80,80);`+
    credito(2409,100,uid(2503))+
    costo(2410,60)+ingreso(2410,110)+credito(2410,20,null,false)+
    costo(2411,13000)+aceptada(2411,2)+gasto(2411,15000)+ingreso(2411)+
    costo(2007,400);
}

export async function margenes(ctx) {
  const usuario = await persona("qa-gerencia","gerente_visor"), c = await conexion(ctx,usuario);
  const op = await conexion(ctx,ctx.op);
  await c.habilitar([h8]);
  await op.habilitar([h7]);
  await foto(ctx,preparar(ctx));
  const caso = ctx.probar;
  const leer = async n=>{
    const r = await c.leer(h8,{embarque:uid(n)});
    assert.equal(r.total,1);
    const [f] = r.filas;
    assert.equal(f.id,uid(n));
    const {status,data} = await call("lc","/rest/v1/rpc/pnl_financiero_embarque",{
      token:usuario.sesion.access_token,method:"POST",body:{_embarque_id:f.id},
    });
    assert.equal(status,200,data?.message);
    if (f.ventaMxn!==null) assert.equal(Number(f.ventaMxn),data.venta.real_mxn);
    if (f.costoMxn!==null) assert.equal(Number(f.costoMxn),data.costo.real_mxn);
    if (f.completa) {
      assert.equal(Number(f.utilidadMxn),data.utilidad_mxn);
      if (data.margen_real_pct===null) assert.equal(f.margenPct,null);
      else assert(Math.abs(Number(f.margenPct)-data.margen_real_pct)<0.000051);
    } else assert.deepEqual([f.utilidadMxn,f.margenPct],[null,null]);
    return f;
  };
  await caso("H8-01",async()=>{
    const f = await leer(2401), [x] = f.columnas;
    assert.equal(f.columnas.length,1);
    assert.deepEqual([x.cotizado,x.ajustado,x.facturado,x.cambioTarifa,x.cambioCompra].map(Number),
      [12000,13000,15000,1000,2000]);
    assert.deepEqual([f.ventaMxn,f.utilidadMxn,f.margenPct].map(Number),[20000,5000,25]);
    assert(f.completa && x.ajusteSellado && !f.debajoDelMinimo);
    const lista = await c.leer(h8,{inicio:"2026-06-01",fin:"2026-06-01"});
    assert.deepEqual(lista.filas.find(q=>q.id===f.id),f);
    ctx.enlaces.push(["margen",f.url,p=>p.getByText("Utilidad real",{exact:true}).first(),usuario]);
    return {id:f.id,utilidad:f.utilidadMxn,margen:f.margenPct,columna:x};
  });
  await caso("H8-02",async()=>{
    const f = await leer(2402);
    assert.equal(Number(f.columnas[0].presupuesto),4500);
    assert.equal(f.costoMxn,null);
    assert(f.motivos.includes("costo_sin_documentar"));
    assert.equal(f.columnas[0].facturado,null);
    return {sinSoporte:f.conceptosSinSoporte,real:f.costoMxn};
  });
  await caso("H8-03",async()=>{
    const f = await leer(2403);
    assert.equal(Number(f.costoMxn),800);
    assert.deepEqual(f.columnas[0].facturas,[compraId(2403)]);
    return {compra:f.costoMxn,fuentes:f.columnas[0].facturas};
  });
  await caso("H8-04",async()=>{
    const f = await leer(2404);
    assert.deepEqual([f.segurosVinculados,Number(f.costoMxn)],[1,120]);
    return {vinculado:f.segurosVinculados,costo:f.costoMxn};
  });
  await caso("H8-05",async()=>{
    const a = await leer(2405), b = await leer(2406);
    assert.deepEqual([Number(a.ventaMxn),Number(b.ventaMxn)],[560,400]);
    assert.equal(a.creditosVenta,1);
    return {factura:facturaId(2405),ventas:[a.ventaMxn,b.ventaMxn],neto:960};
  });
  await caso("H8-06",async()=>{
    const f = await leer(2407);
    assert(f.motivos.includes("sin_tasa"));
    assert.deepEqual(f.columnas.map(q=>[q.moneda,Number(q.facturado)]),[["MXN",100],["USD",200]]);
    assert.equal(f.efectoCambioComprasMxn,null);
    assert.equal(f.margenPct,null);
    return {monedas:f.columnas.map(q=>q.moneda),causas:f.motivos};
  });
  await caso("H8-07",async()=>{
    const a = await leer(2408), b = await leer(2409);
    assert.deepEqual([Number(a.ventaMxn),Number(b.ventaMxn),a.margenPct,b.margenPct],[0,-20,null,null]);
    assert(a.motivos.includes("venta_no_positiva") && b.motivos.includes("venta_no_positiva"));
    return {ventaCero:a.ventaMxn,ventaNegativa:b.ventaMxn,margenes:[null,null]};
  });
  await caso("H8-08",async()=>{
    const f = await leer(2410);
    assert.deepEqual(f.motivos,["costo_sin_documentar","venta_sin_documentar"]);
    assert.deepEqual([f.costoMxn,f.ventaMxn,f.utilidadMxn,f.margenPct],[null,null,null,null]);
    return {motivos:f.motivos,utilidad:null};
  });
  await caso("H8-09",async()=>{
    const f = await leer(2411), x = f.columnas[0];
    assert.deepEqual([f.versionAceptada,Number(x.cotizado),Number(x.ajustado)],[1,12000,13000]);
    assert(!JSON.stringify(f).includes("99999"));
    return {version:1,cotizado:x.cotizado,ajustado:x.ajustado};
  });
  await caso("H8-10",async()=>{
    await op.habilitar([h7,h8],ctx.admin,403);
    assert.deepEqual((await op.listar()).map(t=>t.name),[h7]);
    await op.leer(h8,muestraMargen,{rpc:-32602});
    return {rol:ctx.op.rol,visible:false,permisoDenegado:true};
  });
  await caso("X08",async()=>{
    const [opcion] = (await op.leer(h7,detalleDoc)).filas;
    const f = await leer(2007);
    assert(opcion.motivos.includes("documentos") && opcion.estado==="Arribo");
    assert.equal(f.id,opcion.id);
    assert(f.motivos.includes("costo_sin_documentar") && !f.completa);
    return {id:f.id,operativo:opcion.motivos,financiero:f.motivos};
  });
  await op.revocar();await c.revocar();
}
