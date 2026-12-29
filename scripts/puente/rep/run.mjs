import { iniciar, sembrar } from "./seed.mjs";
import { escenario, fiscalMcp } from "./flow.mjs";
import { antesDelVinculo, cohorte } from "./cohorte.mjs";
import { remesas } from "./remesas.mjs";
import { pac } from "./pac.mjs";
import { edge,conectar } from "./runtime.mjs";
import { caso } from "./cases.mjs";
import { navegador } from "./browser.mjs";
import { url,out } from "../browser/apps.mjs";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import path from "node:path";

const fiscal = process.argv.includes("--fiscal");
const legacy = process.argv.includes("--legacy");
const grupo = process.argv.includes("--cohorte");
const previa = process.argv.includes("--previa");
const reparto = process.argv.includes("--remesas") || process.argv.includes("--medir");
const report = { legacy, salidas:0, ui:[], mcp:[], pac:[], casos:[] };
const stops=[];
try {
  const a=await iniciar();
  const sim=await pac(report);
  stops.push(sim.stop);
  const stages=await Promise.all(["mcp-librecarga","mcp-librepaq","facturapi-cancelar-rep"].map(async name=>{
    const e=await edge(name,name==="facturapi-cancelar-rep"||(fiscal && name==="mcp-librecarga")?sim.url:null,report);stops.push(e.stop);return e;
  }));
  const [lc,lp]=await Promise.all(["lc","lp"].map((k,i)=>conectar(k,stages[i].port,a[k],report,stops,fiscal)));
  const browser=fiscal?null:await navegador(stages[2].port,a.lc,report);
  if(browser) stops.push(browser.stop);
  if(fiscal) {
    for(const modo of ["omitido","perdida","sinAcuse","rechazo"]) {
      await fiscalMcp({a,lc,lp,pac:sim,report},modo);
      assert.deepEqual(sim.errors,[]);
    }
  } else if(legacy){
    const c=caso("omitido",a.fecha);
    await sembrar(c,a.actor);
    const base={cuenta:c.banco,original:c.original};
    const estado=await lc("lc_consultar_sustitucion_rep",base);
    const previo=await lc("lc_previsualizar_sustitucion_rep",base);
    const expediente=await lp("lp_expediente_poliza",{uuid:c.original});
    assert.equal(estado.fase,"sin_intento");
    assert.equal(estado.conciliado,true);
    assert.equal(expediente.journals.length,1);
    const b=await browser.abrir(url("lc")+"/facturacion/"+c.factura+"?tab=cobros",1280);
    await b.dialog.getByText(/El importe coincide/).waitFor();
    await b.capture("anterior");
    await b.close();
    assert.equal(previo.puedePreparar,false);
    assert.equal(report.pac.length,0);
  } else if (previa) await antesDelVinculo({a,lc,report});
  else if (reparto) await remesas({a,lc,lp,browser,pac:sim,report},process.argv.includes("--medir"));
  else if (grupo) await cohorte({a,lc,lp,browser,pac:sim,report});
  else {
    const list=process.argv.slice(2);
    const suite=["omitido:mcp","tasa:directo","mixto:mcp","perdida:mcp","rechazo:directo","ajeno:mcp",
      "sinAcuse:directo","igual:directo","pendiente:directo","faltante:directo","fecha:directo"];
    for (const s of list.length?list:suite) {
      assert.ok(suite.includes(s),"Caso desconocido "+s);
      const [modo,canal]=s.split(":");
      await escenario({a,lc,lp,browser,pac:sim,report},modo,canal);
      assert.deepEqual(sim.errors,[]);
    }
  }
  assert.equal(report.salidas,0);
  report.ok=true;
} finally {
  const errors=[];
  for(const close of stops.reverse())try {await close();} catch(e){errors.push(e);}
  if(errors.length)report.ok=false;
  const archivo=fiscal?"fiscal":legacy?"anterior":reparto?"remesas":previa?"previa":grupo?"cohorte":"resultado";
  writeFileSync(path.join(out,"rep",archivo+".json"),JSON.stringify(report,null,2));
  if(errors.length)throw new AggregateError(errors);
}
