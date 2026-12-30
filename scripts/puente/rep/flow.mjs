import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { caso } from "./cases.mjs";
import { sembrar } from "./seed.mjs";
import { historial } from "./historial.mjs";
import { url } from "../browser/apps.mjs";
import { sql } from "../local-docker.mjs";
import { fixture } from "../local-fixtures.mjs";

async function confirmar(b,name) {
  const button = b.dialog.getByRole("button",{name,exact:true});
  await button.waitFor();
  assert.ok(await button.isDisabled());
  const box = b.dialog.getByRole("checkbox");
  await box.focus();
  assert.ok(await box.evaluate(el=>el===document.activeElement));
  await b.page.keyboard.press("Space");
  assert.ok(await box.isChecked());
  await button.press("Enter");
}
function saldos(c) {
  return JSON.parse(sql("lc",`SELECT json_build_object(
    'pago',(SELECT json_agg(json_build_array(id,fecha_pago,monto,monto_aplicado_factura,tipo_cambio,cuenta_bancaria_id,
      diferencia_cambiaria_mxn)) FROM pagos_factura WHERE factura_id='${c.factura}' AND deleted_at IS NULL),
    'abono',(SELECT json_agg(json_build_array(id,pago_factura_id,estado_conciliacion,fecha,abono)) FROM bbva_movimientos
      WHERE cuenta_bancaria_id='${c.banco}' AND pago_factura_id='${c.pago}' AND deleted_at IS NULL),
    'aplicacion',(SELECT json_agg(json_build_array(id,importe,movimiento_id,reverso) ORDER BY id) FROM banco_aplicaciones
      WHERE evidencia_id='${c.linea}'),
    'factura',(SELECT json_build_array(id,estado,total,uuid_fiscal) FROM facturas WHERE id='${c.factura}'),
    'saldo',saldo_cuenta_bancaria('${c.banco}'),
    'comision',(SELECT count(*) FROM comisiones_devengadas WHERE factura_id='${c.factura}'),
    'broker',(SELECT count(*) FROM comisiones_broker WHERE factura_id='${c.factura}'),
    'cola',(SELECT json_agg(json_build_array(id,kind,version,status,attempts,payload IS NULL) ORDER BY version)
      FROM lp_outbox WHERE org='${fixture.org}' AND source IN ('${c.pago}','bank:${c.movimiento}','${c.factura}')),
    'conexion',(SELECT state FROM lp_connections WHERE org='${fixture.org}'),
    'envios',(SELECT sum(attempts) FROM lp_outbox WHERE org='${fixture.org}'))`));
}
// Sólo en el laboratorio de red aislada con PAC simulado y registros sintéticos.
export async function fiscalMcp({a,lc,lp,pac,report},modo) {
  const c=caso(modo,a.fecha);
  await sembrar(c,a.actor);
  const item=pac.registrar(c), anterior=saldos(c);
  const expediente=()=>lp("lp_expediente_poliza",{uuid:c.original});
  const polizas=(await expediente()).journals;
  const ids={cuenta:c.banco,original:c.original};
  const vista=await lc("lc_previsualizar_sustitucion_rep",ids);
  assert.equal(vista.puedePreparar,true);
  const {solicitud,revision}=await lc("lc_preparar_sustitucion_rep",{...ids,revision:vista.revision,clave:randomUUID()});
  assert.equal(revision,vista.revision);
  const base={...ids,solicitud};
  const actualizar=()=>lc("lc_actualizar_sustitucion_rep",base);
  const recuperada=await lc("lc_actualizar_sustitucion_rep",ids);
  assert.equal(recuperada.solicitud,solicitud);
  assert.equal(recuperada.comparacion.tipoCambio,17);
  assert.equal(item.creados,0);
  const timbrar=()=>lc("lc_timbrar_sustituto_rep",{...base,revision,autorizacion:"TIMBRAR SUSTITUTO"});
  let alta=await timbrar();
  if(modo==="perdida") {
    assert.equal(alta.fase,"emitiendo");
    alta=await actualizar();
  }
  assert.equal(alta.fase,"emitido");
  assert.equal(alta.sustituto,c.nuevo);
  assert.equal(alta.folioSustituto,"P"+(c.folio+1));
  assert.equal((await timbrar()).fase,"emitido");
  assert.equal(item.cancelados,0);
  const cancelar=()=>lc("lc_cancelar_original_rep",{...base,revision,sustituto:alta.sustituto,autorizacion:"CANCELAR ORIGINAL"});
  assert.equal((await cancelar()).fase,"cancelando");
  assert.equal((await cancelar()).fase,"cancelando");
  if(modo==="sinAcuse") assert.equal((await lc("lc_actualizar_sustitucion_rep",ids)).fase,"cancelando");
  const fin=await actualizar();
  assert.equal(fin.fase,modo==="rechazo"?"rechazada":"finalizada");
  assert.equal(fin.repActual,modo==="rechazo"?c.original:c.nuevo);
  assert.equal(!!fin.acuse,modo!=="rechazo");
  assert.ok(fin.conciliado && fin.xmlArchivado);
  assert.equal((await lc("lc_consultar_sustitucion_rep",base)).fase,fin.fase);
  assert.equal(sql("lc",`SELECT count(*) FROM sustituciones_rep WHERE propuesta_mcp='${solicitud}'
    AND timbrado_via_mcp AND cancelacion_via_mcp AND actor='${a.actor}' AND cancela='${a.actor}'`),"1");
  assert.deepEqual([item.creados,item.cancelados],[1,1]);
  assert.deepEqual(saldos(c),anterior);
  assert.deepEqual((await expediente()).journals,polizas);
  report.casos.push({modo,canal:"fiscal",estado:fin.fase,intentos:item.creados,cancelaciones:item.cancelados,acuse:!!fin.acuse});
  console.log("MCP fiscal",modo,fin.fase);
}

export async function escenario({a,lc,lp,browser,pac,report},modo,canal,semilla) {
  const c=semilla??caso(modo,a.fecha);
  if (!semilla) await sembrar(c,a.actor);
  const item=pac.registrar(c);
  const base={cuenta:c.banco,original:c.original};
  const anterior=saldos(c);
  assert.deepEqual(anterior.cola.map(e=>e[1]).sort(),["receipt","receipt","rep","sale"]);
  assert.ok(anterior.cola.every(e=>e[3]==="queued"&&e[4]===0&&e[5]));
  const estado=await lc("lc_consultar_sustitucion_rep",base);
  assert.equal(estado.fase,"sin_intento");
  const expediente=await lp("lp_expediente_poliza",{uuid:c.original});
  assert.equal(expediente.journals.length,1);
  const directo=url("lc")+"/facturacion/"+c.factura+"?tab=cobros";
  const revisar=()=>lc("lc_previsualizar_sustitucion_rep",base);
  if (modo==="fecha"||modo==="faltante") {
    const causa=modo==="fecha"?/fecha del abono/i:/Falta el XML/i;
    // La interfaz explica el respaldo faltante y el conector usa el mensaje de recuperación exacta.
    const code=modo==="fecha"?"MCP_REP_FECHA":"MCP_REP_XML";
    const message=modo==="fecha"?causa:/No pude recuperar el XML exacto/i;
    await assert.rejects(revisar,{code,message});
    const b=await browser.abrir(directo,360);
    try {
      await b.dialog.getByRole("alert").filter({hasText:causa}).waitFor();
      assert.equal(await b.dialog.getByRole("button",{name:"Timbrar sustituto"}).count(),0);
      await b.capture(modo+"-"+canal);
      assert.equal(item.creados+item.cancelados,0);
      const final=await lc("lc_consultar_sustitucion_rep",base);
      assert.equal(final.fase,"sin_intento");
      assert.equal(final.repActual,c.original);
      assert.deepEqual(saldos(c),anterior);
      assert.deepEqual((await lp("lp_expediente_poliza",{uuid:c.original})).journals,expediente.journals);
      report.casos.push({modo,canal,pago:c.pago,estado:final.fase,antes:anterior,despues:saldos(c),
        intentos:0,cancelaciones:0,acuse:false,polizas:1,copia:c.copia,remesa:c.remesa});
      return;
    } finally { await b.close(); }
  }
  const previo=await revisar();
  console.log("MCP",modo,canal,estado.conciliado,previo.puedePreparar,previo.fiscal?.diferencias);
  assert.equal(previo.fiscal.totalMxn,c.monto*17);
  assert.equal(previo.fiscal.iva,c.iva);
  assert.equal(previo.fiscal.ivaMxn,c.iva*17);
  assert.equal(previo.equivalencia,1);
  let link=directo;
  if(canal==="mcp") {
    const args={...base,revision:previo.revision,clave:randomUUID()};
    const propuesta=await lc("lc_preparar_sustitucion_rep",args);
    const repetida=await lc("lc_preparar_sustitucion_rep",args);
    assert.equal(repetida.solicitud,propuesta.solicitud);
    assert.equal(propuesta.estadoPropuesta,"pendiente");
    base.solicitud=propuesta.solicitud;
    link=propuesta.enlaceRevision;
  }
  const b=await browser.abrir(link,canal==="mcp"?1280:360);
  const nombre=(c.copia?"copia-"+c.copia+"-":"")+modo+"-"+canal;
  const actualizar=async()=>{
    const [respuesta]=await Promise.all([
      b.page.waitForResponse(r=>new URL(r.url()).pathname.endsWith("/facturapi-cancelar-rep")&&r.request().method()==="POST"),
      b.dialog.getByRole("button",{name:"Actualizar estado"}).click(),
    ]);
    assert.equal(respuesta.status(),200);
    await respuesta.finished();
  };
  let esperado="finalizada";
  try {
    await b.dialog.getByText("Pago en MXN").waitFor();
    const resumen=await b.dialog.getByRole("region",{name:"Comparación fiscal"}).innerText();
    assert.ok(resumen.includes((17*c.monto).toLocaleString("es-MX",{minimumFractionDigits:2})));
    assert.equal(item.creados,0);
    await b.capture(nombre);
    if(modo==="pendiente" || modo==="igual"){
      assert.equal(previo.puedePreparar,false);
      assert.equal(await b.dialog.getByRole("button",{name:"Timbrar sustituto"}).count(),0);
      esperado="sin_intento";
    } else {
      assert.equal(previo.puedePreparar,true);
      await confirmar(b,"Timbrar sustituto");
      if(modo==="perdida"||modo==="ajeno"){
        await b.dialog.getByText(/Falta confirmar el timbrado/).waitFor();
        await b.page.reload({waitUntil:"domcontentloaded"});
        await b.ver(true);
        await actualizar();
      }
      if(modo==="ajeno"){
        esperado="emitiendo";
        await b.dialog.getByText(/Falta confirmar el timbrado/).waitFor();
        assert.equal(item.cancelados,0);
      } else {
        await b.dialog.getByText(/Paso 2 de 2/).waitFor();
        assert.equal(item.creados,1);assert.equal(item.cancelados,0);
        await confirmar(b,"Solicitar cancelación del original");
        await b.dialog.getByText(/LibreCarga revisa el estado cada 30 minutos/).first().waitFor();
        assert.equal(await b.dialog.getByRole("checkbox").count(),0);
        await b.capture(nombre+"-espera");
        await actualizar();
        if(modo==="sinAcuse"){
          await b.dialog.getByText(/LibreCarga revisa el estado cada 30 minutos/).first().waitFor();
          await actualizar();
        }
        if(modo==="rechazo") {
          await b.dialog.getByText(/La cancelación fue rechazada/).waitFor();
          esperado="rechazada";
        } else {
          await b.dialog.getByText(/Sustitución completada/).waitFor();
        }
        assert.equal(item.cancelados,1);
        await b.capture(nombre+"-fin");
        await b.dialog.getByRole("button",{name:"Cerrar",exact:true}).last().click();
        await b.dialog.waitFor({state:"hidden"});
        const folio="P"+(c.folio+Number(esperado==="finalizada"));
        await b.page.getByText("Historial de pagos",{exact:true}).first().waitFor();
        await b.page.getByText(folio,{exact:true}).first().waitFor();
        if (canal==="mcp" && esperado==="finalizada") {
          await b.page.getByText(modo==="perdida" ? /Cambió el REP. Consulta el historial del cobro/ : /Se completó la sustitución del REP/).waitFor();
          assert.equal(await b.page.getByRole("button",{name:"Revisar sustitución"}).count(),0);
        }
        await b.capture(nombre+"-historial");
        if (esperado==="finalizada") await historial(b,c,nombre);
      }
    }
  } catch(e) {
    await b.capture("fallo");
    console.error((await b.page.locator("body").innerText().catch(()=>"")).slice(-500));
    throw e;
  } finally {await b.close();}
  assert.deepEqual(saldos(c),anterior);
  assert.equal(anterior.pago.length,1);assert.equal(anterior.abono.length,1);
  assert.equal(anterior.conexion,"paused");assert.equal(anterior.envios,0);
  const final=await lc("lc_consultar_sustitucion_rep",base);
  assert.equal(final.fase,esperado);
  if(modo==="perdida") assert.equal(item.consultas,1);
  if(esperado==="finalizada"){
    assert.ok(final.conciliado && final.acuse && final.xmlArchivado && !final.requiereRevisionHumana);
    assert.equal(final.repActual,c.nuevo);assert.equal(final.pago,c.pago);
  } else assert.equal(final.repActual,c.original);
  const despues=await lp("lp_expediente_poliza",{uuid:c.original});
  assert.deepEqual(despues.journals,expediente.journals);
  report.casos.push({modo,canal,pago:c.pago,estado:final.fase,antes:anterior,despues:saldos(c),
    intentos:item.creados,cancelaciones:item.cancelados,acuse:!!final.acuse,polizas:despues.journals.length,
    copia:c.copia,remesa:c.remesa,recuperaciones:item.consultas,repAntes:c.original,repDespues:final.repActual,
    descargaAcuse:esperado==="finalizada"});
}
