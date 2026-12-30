import assert from "node:assert/strict";
import { call } from "../local-fixtures.mjs";
import { conexion } from "./cliente.mjs";
import { persona, cuentaB } from "./semilla.mjs";
import { cobro, foto, h2, org, otroCliente, otherOrg, uid } from "./semilla01.mjs";
import { desplazar } from "./facturacion.mjs";

export const h4 = "lc_cartera", h5 = "lc_cotejo_contable", h6 = "lc_simular_remesa";
const referencia = "2026-12-01";
const tercero = n=>uid(800+n);
const proveedorB = uid(880);
const categoria = uid(890);
const cliente = n=>`INSERT INTO public.clientes(id,organization_id,nombre,email)
  VALUES('${tercero(n)}','${org}','Cartera ${n}','cartera-${n}@example.test');`;
const proveedor = (n,empresa=org)=>`INSERT INTO public.proveedores(id,organization_id,nombre,categoria,tipo)
  VALUES('${uid(n)}','${empresa}','Proveedor ${n}','Logistico','Naviera');`;
function venta(n,cl,monto,dia,moneda="MXN",tc=1,empresa=org) {
  return `INSERT INTO public.facturas(id,organization_id,cliente_id,cliente_nombre,numero,fecha_emision,fecha_vencimiento,
    moneda,tipo_cambio,total,subtotal,iva,estado,metodo_pago,ambiente)
    VALUES('${uid(n)}','${empresa}','${cl}','Cartera','C-${n}',date '${dia}'-120,'${dia}',
      '${moneda}',${tc},${monto},${monto},0,'Emitida','PPD','sandbox');`;
}
export function compra(n,prov,monto,dia,estado="Vigente",aprobacion="aprobada",empresa=org) {
  return `INSERT INTO public.proveedor_facturas(id,organization_id,proveedor_id,proveedor_nombre,
    categoria_presupuesto_id,folio_proveedor,folio_interno,fecha_emision,fecha_vencimiento,
    subtotal,total,moneda,estado,estado_aprobacion)
    VALUES('${uid(n)}','${empresa}','${prov}','Proveedor','${empresa===org?categoria:uid(891)}','F-${n}','CP-${n}',
      date '${dia}'-45,'${dia}',${monto},${monto},'MXN','${estado}','${aprobacion}');`;
}
async function comparar(ctx,consulta,filtro) {
  const cobrar = filtro.vista==="cobrar";
  const rpc = cobrar?"cxc_aging_clientes":"cxp_aging_proveedores";
  const {status,data} = await call("lc","/rest/v1/rpc/"+rpc,{ method:"POST",token:ctx.admin.sesion.access_token,
    body:{ p_org:org,p_fecha:filtro.referencia??referencia } });
  assert.equal(status,200,data?.message);
  const filas = data.filter(x=>(cobrar?x.cliente_id:x.proveedor_id)===filtro.tercero);
  const totales = consulta.resumen.divisas;
  assert.equal(filas.length,totales.length);
  for(const f of filas){
    const t = totales.find(x=>x.moneda===f.moneda);
    assert.deepEqual([t.total,t.vigente,t.d1_30,t.d31_60,t.d61_90,t.mas90].map(Number),
      [f.saldo_total,f.vigente,f.d_1_30,f.d_31_60,f.d_61_90,f.mas_90]);
  }
}
export async function cartera(ctx) {
  const c = await conexion(ctx,await persona("qa-cartera","contador"),"lectura");
  const b = await conexion(ctx,ctx.otra);
  await c.habilitar([h2,h4]);await b.habilitar([h4],ctx.otra);
  const caso=ctx.probar;
  const consultar = async (vista,n,fecha=referencia)=>{
    const filtros = {vista,tercero:tercero(n),referencia:fecha};
    const r = await c.leer(h4,filtros);
    await comparar(ctx,r,filtros);
    return r;
  };
  await caso("H4-01",async()=>{
    await foto(ctx,cliente(1)+[0,1,30,31,60,61,90,91].map((d,i)=>venta(900+i,tercero(1),100,desplazar(referencia,-d))).join("\n"));
    const r = await consultar("cobrar",1);
    const [t] = r.resumen.divisas;
    assert.equal(r.total,8);
    assert.deepEqual([t.vigente,t.d1_30,t.d31_60,t.d61_90,t.mas90,t.total].map(Number),[100,200,200,200,100,800]);
    return t;
  });
  await caso("H4-02",async()=>{
    await foto(ctx,cliente(2)+venta(910,tercero(2),1000,"2026-11-01","USD",18)+
      cobro(911,910,"2026-11-25",250,"Timbrado")+
      `UPDATE public.pagos_factura SET moneda='USD',tipo_cambio=18,uuid_rep='${uid(912)}' WHERE id='${uid(911)}';
       INSERT INTO public.factura_notas_credito(organization_id,factura_id,folio,monto,moneda,tipo_cambio,estado)
       VALUES('${org}','${uid(910)}','NC-910',100,'USD',18,'Timbrada');`);
    const [f] = (await consultar("cobrar",2)).filas;
    assert.deepEqual([f.saldo,f.pagado,f.notas].map(Number),[650,250,100]);
    return { moneda:f.moneda,saldo:f.saldo,pago:f.pagado,notas:f.notas };
  });
  await caso("H4-03",async()=>{
    await foto(ctx,`INSERT INTO public.presupuesto_categorias(id,organization_id,nombre)
      VALUES('${categoria}','${org}','Gastos de viaje'),('${uid(891)}','${otherOrg}','Gastos de viaje');`+
      proveedor(803)+compra(920,tercero(3),800,referencia)+
      `INSERT INTO public.pagos_proveedor(id,organization_id,proveedor_factura_id,fecha_pago,monto,monto_en_moneda_factura)
       VALUES('${uid(921)}','${org}','${uid(920)}','2026-11-30',200,200);
       INSERT INTO public.proveedor_notas_credito(organization_id,proveedor_factura_id,folio_nc,monto,moneda,estado)
       VALUES('${org}','${uid(920)}','NC-920',50,'MXN','Aplicada');`);
    const [f] = (await consultar("pagar",3)).filas;
    assert.deepEqual([f.saldo,f.pagado,f.notas].map(Number),[550,200,50]);
    return { saldo:f.saldo,pago:f.pagado,notas:f.notas };
  });
  await caso("H4-04",async()=>{
    await foto(ctx,proveedor(804)+compra(930,tercero(4),100,referencia,"Borrador")+
      compra(931,tercero(4),200,referencia,"Cancelada")+compra(932,tercero(4),300,referencia,"Vigente","rechazada")+
      `UPDATE public.proveedor_facturas SET estado_captura='pendiente_xml' WHERE id='${uid(930)}';`);
    const r = await consultar("pagar",4);
    assert.equal(r.total,0);
    assert.equal(r.resumen.documentacionPendiente,1);
    return { exigibles:r.total,xmlPendiente:1 };
  });
  await caso("H4-05",async()=>{
    await foto(ctx,cliente(5)+["MXN","USD","EUR"].map((m,i)=>venta(940+i,tercero(5),100,referencia,m,[1,17,20][i])).join("\n"));
    const r = await consultar("cobrar",5);
    const saldos = Object.fromEntries(r.resumen.divisas.map(t=>[t.moneda,Number(t.total)]));
    assert.deepEqual(saldos,{USD:100,MXN:100,EUR:100});
    assert.equal((await c.leer(h4,{vista:"cobrar",tercero:tercero(5),moneda:"EUR"})).total,1);
    return saldos;
  });
  await caso("H4-06",async()=>{
    const r = await consultar("cobrar",2,"2026-10-31");
    assert.equal(r.resumen.alcance,"saldos_actuales");
    assert.equal(Number(r.resumen.divisas[0].vigente),650);
    assert.equal(Number((await consultar("cobrar",2)).resumen.divisas[0].d1_30),650);
    return { alcance:r.resumen.alcance, saldo:r.filas[0].saldo,referencia:r.resumen.referencia };
  });
  await caso("H4-07",async()=>{
    await foto(ctx,proveedor(807)+compra(950,tercero(7),900,referencia)+[540,541].map((e,i)=>
      `INSERT INTO public.conceptos_costo(id,embarque_id,organization_id,concepto,monto,moneda,proveedor_id)
        VALUES('${uid(951+i)}','${uid(e)}','${org}','Flete',${400+100*i},'MXN','${tercero(7)}');
       INSERT INTO public.proveedor_facturas_conceptos(organization_id,proveedor_factura_id,concepto_costo_id,monto)
        VALUES('${org}','${uid(950)}','${uid(951+i)}',${400+100*i});`).join("\n"));
    const r = await consultar("pagar",7);
    assert.equal(r.total,1);
    assert.equal(Number(r.filas[0].saldo),900);
    return { facturas:1,asignaciones:2,saldo:900 };
  });
  const flujo = ()=>b.leer(h4,{vista:"flujo",referencia});
  await caso("H4-08",async()=>{
    await foto(ctx,proveedor(880,otherOrg)+venta(960,otroCliente,300,referencia,"MXN",1,otherOrg)+
      compra(961,proveedorB,1500,"2027-01-10","Vigente","aprobada",otherOrg)+
      `UPDATE public.proveedor_facturas SET fecha_programada_pago='${referencia}' WHERE id='${uid(961)}';
       UPDATE public.cuentas_bancarias SET saldo_inicial=1000,fecha_saldo_inicial='2025-01-01' WHERE id='${cuentaB}';`);
    const r = await flujo();
    const [s] = r.resumen.semanas;
    assert.deepEqual([r.resumen.inicialMxn,s.entradasMxn,s.salidasMxn,s.saldoMxn].map(Number),[1000,300,1500,-200]);
    assert(s.deficit && !r.resumen.parcial);
    const [real] = await ctx.verificar.db.lc`SELECT public.saldo_cuenta_bancaria(${cuentaB}) saldo`;
    assert.equal(Number(real.saldo),1000);
    return { proyectado:s.saldoMxn, saldoReal:real.saldo, semanas:r.resumen.semanas.length };
  });
  await caso("H4-09",async()=>{
    await foto(ctx,venta(962,otroCliente,30,referencia,"USD",1,otherOrg)+
      venta(963,otroCliente,90,"2026-11-02","MXN",1,otherOrg));
    const r = await flujo();
    const [t] = r.resumen.sinTasa,[v] = r.resumen.fuera;
    assert(r.resumen.parcial);
    assert.deepEqual([t.moneda,Number(t.nominal),v.moneda,Number(v.nominal)],["USD",30,"MXN",90]);
    assert.equal(Number(r.resumen.semanas[0].entradasMxn),300);
    return { sinTasa:t,vencido:v };
  });
  await caso("H4-10",async()=>{
    await foto(ctx,`UPDATE public.cuentas_bancarias SET activa=false WHERE id='${cuentaB}';
      UPDATE public.facturas SET deleted_at=now() WHERE id IN ('${uid(960)}','${uid(962)}','${uid(963)}');
      UPDATE public.proveedor_facturas SET deleted_at=now() WHERE id='${uid(961)}';`+
      venta(964,otroCliente,500,referencia,"MXN",1,otherOrg));
    const r = await flujo(), [s] = r.resumen.semanas;
    assert.deepEqual([Number(s.flujoMxn),r.resumen.inicialMxn,s.saldoMxn,s.deficit],[500,null,null,null]);
    await foto(ctx,`UPDATE public.cuentas_bancarias SET activa=true WHERE id='${cuentaB}';`);
    return { flujo:s.flujoMxn, inicial:r.resumen.inicialMxn, saldo:s.saldoMxn };
  });
  await caso("X05",async()=>{
    await foto(ctx,cliente(9)+venta(970,tercero(9),1000,referencia)+cobro(971,970,"2026-11-01",400,"Pendiente"));
    const pendientes = await c.leer(h2,{inicio:"2026-11-01",fin:referencia,cliente:tercero(9),tipo:"rep_pendiente"});
    const [p] = pendientes.filas,[f] = (await consultar("cobrar",9)).filas;
    assert.equal(p.factura,f.id);
    assert.deepEqual([Number(p.importe),Number(f.saldo)],[400,600]);
    return { id:f.id, cobro:p.importe, saldo:f.saldo };
  });
  await c.revocar();
  await b.revocar();
}
