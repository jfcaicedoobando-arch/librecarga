import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { sql } from "../local-docker.mjs";
import { call, fixture } from "../local-fixtures.mjs";
import { url } from "../browser/apps.mjs";
import { caso } from "./cases.mjs";
import { sembrar } from "./seed.mjs";
import { escenario } from "./flow.mjs";

const motivo = "Transferencia del cliente de prueba verificada contra el aviso";
const anchos = [390,320,768,1024,1280,1440];

async function semilla(a, n) {
  const linea=randomUUID(), banco=randomUUID(), cliente=randomUUID(), statementId=randomUUID();
  const cobros=Array.from({length:n},(_,i)=>({
    ...caso(i===0?"perdida":i%2?"mixto":"tasa",a.fecha), sinVinculo:true, linea, banco, cliente, partida:i+1,
  }));
  const deposito=cobros.reduce((s,c)=>s+c.monto,0);
  for (const c of cobros) await sembrar({...c,deposito},a.actor);
  sql("lc",`BEGIN;
    INSERT INTO banco_estados(id,organization_id,cuenta_id,digest,moneda,desde,hasta,destino,rfc,enlace,version,entregada)
    VALUES('${statementId}','${fixture.org}','${banco}','${linea}','USD','${a.fecha}','${a.fecha}','prueba',
      '${fixture.rfc}',sha256(convert_to('remesa-sintetica','UTF8')),1,1);
    INSERT INTO banco_versiones(estado_id,version,origen,estado,lectura,autor,acuse)
    VALUES('${statementId}',1,'manual','verified',jsonb_build_object('opening',0,'closing',${deposito},
      'credits',${deposito},'debits',0,'creditCount',1,'debitCount',0,'lines',jsonb_build_array(
      jsonb_build_object('id','${linea}','date','${a.fecha}','amount',${deposito}))),'${a.actor}',now());
    COMMIT;`);
  const link=url("lc")+"/tesoreria/conciliacion?cuenta="+banco+"&mes="+a.fecha.slice(0,7)+"&linea="+linea;
  return {cobros,link,deposito,cuenta:banco,linea,statementId,version:1};
}

async function soporte(b) {
  const {page}=b;
  const elegir=page.getByRole("button",{name:"Revisar grupo 1",exact:true});
  await elegir.waitFor({timeout:10000});
  await elegir.click();
  await page.getByLabel(/Justificación, orden/).fill(motivo);
  const exp=page.getByRole("button",{name:/Expediente del depósito/});
  if (await exp.getAttribute("aria-expanded")==="false") await exp.click();
  const archivo=page.getByLabel(/Aviso y desglose del cliente/);
  await archivo.waitFor();
  return archivo;
}

async function medir(browser,link,report,antes) {
  report.medidas=[];
  for (const width of anchos) {
    const inicio=performance.now();
    const b=await browser.abrir(link,width,{tema:width===768 || width===1440?"dark":"light",alto:width===1280?640:844});
    try {
      const input=await soporte(b);
      const ms=Math.round(performance.now()-inicio);
      const dim=await input.evaluate(el=>({ancho:el.getBoundingClientRect().width,
        exceso:document.documentElement.scrollWidth-innerWidth,oscuro:document.documentElement.classList.contains("dark")}));
      await input.focus();
      await b.capture("expediente-"+width);
      report.medidas.push({width,ms,...dim});
      console.log("Expediente",width,ms,dim);
      if(!antes) {
        assert.ok(dim.exceso<=1,"desbordamiento en "+width);
        if(width===390) assert.ok(dim.ancho>=340,"ancho de aviso");
      }
    } catch(e) {
      console.log((await b.page.locator("body").innerText()).slice(-1600));
      await b.capture("error-banco");
      throw e;
    } finally {await b.close();}
  }
}

export async function remesas(entorno,antes) {
  const {a,browser,report}=entorno;
  const r=await semilla(a,3);
  await medir(browser,r.link,report,antes);
  if(antes) return;
  await comprobar(entorno,r,false);
  await comprobar(entorno,await semilla(a,6),true);
}

async function comprobar(entorno,r,asistida) {
  const {lc,browser}=entorno;
  const {cuenta,linea,statementId,version,cobros,link}=r;
  const previo=await lc("lc_previsualizar_sustitucion_rep",{cuenta,original:cobros[0].original});
  assert.equal(previo.puedePreparar,false);
  const consulta={cuenta,statementId,version,linea,posibilidades:true};
  const {posibilidades:p}=await lc("lc_detalle_operativo",consulta);
  const grupo=p.grupos.find(g=>g.partidas.length===cobros.length);
  assert.ok(grupo?.requiereAviso);
  assert.deepEqual(grupo.partidas.map(x=>x.movimiento).sort(),cobros.map(x=>x.movimiento).sort());
  const args={cuenta,statementId,version,modo:"remesa",motivo,clave:randomUUID(),
    partidas:cobros.map(c=>({linea,movimiento:c.movimiento,importe:c.monto}))};
  await assert.rejects(lc("lc_preparar_vinculos",args),/expediente/);
  const b=await browser.abrir(link,390);
  try {
    const archivo=await soporte(b);
    const confirmar=b.page.getByRole("button",{name:/Confirmar distribución completa/});
    assert.ok(await confirmar.isDisabled());
    await archivo.setInputFiles({name:"aviso.pdf",mimeType:"application/pdf",buffer:Buffer.from("%PDF-1.7 aviso de prueba %%EOF")});
    await b.page.getByLabel(/Cotejé el ordenante/).check();
    await b.page.getByRole("button",{name:"Guardar expediente"}).click();
    await b.page.getByText(/Reparto documentado/).waitFor();
    if(!asistida) {
      await Promise.all([
        b.page.waitForResponse(res=>res.url().endsWith("/banco_expediente_cobro")&&
          res.request().method()==="POST" && res.status()===200),
        confirmar.click(),
      ]);
    }
  } catch(e) {
    console.log((await b.page.locator("body").innerText()).slice(-1450));
    throw e;
  } finally {await b.close();}
  if(asistida) await aprobar(entorno,args);
  const resultado=JSON.parse(sql("lc",`SELECT json_build_array(count(*),sum(importe),count(DISTINCT movimiento_id))
    FROM banco_aplicaciones WHERE evidencia_id='${linea}' AND reverso IS NULL`));
  assert.deepEqual(resultado,[cobros.length,r.deposito,cobros.length]);
  const actual=await lc("lc_detalle_operativo",consulta);
  assert.equal(Number(actual.posibilidades.pendiente),0);
  await escenario(entorno,cobros[0].modo,asistida?"mcp":"directo",cobros[0]);
}

async function aprobar({lc,browser,a},args) {
  const propuesta=await lc("lc_preparar_vinculos",args);
  assert.equal(propuesta.resumen.estadoAviso,"vigente");
  const b=await browser.abrir(propuesta.revision,1280);
  let decisiones=0;
  try {
    const {page}=b;
    await page.route("**/rpc/mcp_erp",async route=>{
      if (route.request().postDataJSON()?.p_accion!=="aprobar") return route.continue();
      decisiones++;
      // Sólo Chromium resuelve lc.localhost. El cliente de Node usa la
      // misma API local con la sesión de prueba y pierde la respuesta.
      const res=await call("lc","/rest/v1/rpc/mcp_erp",{
        method:"POST",token:a.lc.access_token,body:route.request().postDataJSON(),
      });
      assert.equal(res.status,200,res.data?.message);
      assert.equal(res.data.acuse.solicitud,propuesta.id);
      await route.abort("failed");
    });
    await page.getByLabel("Motivo de tu decisión").fill(motivo);
    await page.getByLabel(/Revisé la evidencia/).click();
    await page.getByRole("button",{name:"Confirmar vínculos",exact:true}).click();
    await page.getByLabel("Motivo de tu decisión").waitFor({state:"hidden"});
    await page.getByRole("button",{name:/comprobar acuse/i}).first().click();
    await page.getByText("6 vínculos registrados",{exact:true}).waitFor();
    assert.equal(decisiones,1);
    const estado=await lc("lc_estado",{id:propuesta.id});
    assert.equal(estado.acuse.vinculos.length,6);
  } catch(e) {
    console.log((await b.page.locator("body").innerText()).slice(-1300));
    await b.capture("fallo-acuse");
    throw e;
  } finally {await b.close();}
}
