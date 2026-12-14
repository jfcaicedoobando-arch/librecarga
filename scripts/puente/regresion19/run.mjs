// Ejecutar tras local-evidence y browser/run.mjs en el laboratorio aislado.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { checkNetwork, out } from "../browser/apps.mjs";
import { root, paq, sql } from "../local-docker.mjs";
import { address } from "../local-fixtures.mjs";

checkNetwork();
const dir = path.dirname(fileURLToPath(import.meta.url));
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const git = cwd => execFileSync("git",["rev-parse","HEAD"],{cwd,encoding:"utf8",windowsHide:true}).trim();
const browser = JSON.parse(readFileSync(path.join(out,"resultado.json"),"utf8"));
assert.equal(browser.estado,"aprobado");
for (const [key,migration] of [["lc","0171_librepaq_centavo_anticipo"],["lp","20261227000019_librecarga_pago_comision"]]) {
  assert.equal(sql(key,"SHOW cron.launch_active_jobs"),"off");
  assert.equal(await (await fetch(address(key)+"/health",{redirect:"error"})).text(),"puente-local-"+key);
  assert.equal(sql(key,"SELECT count(*) FROM puente_test.migrations WHERE file LIKE '%"+migration+".sql'"),"1");
}
const steps = [
  ["ventas/fiscales",["FIN-01","FIN-02"]],
  ["fechas/fechas",["FIN-03","FIN-06","FIN-07"]],
  ["compras/valuacion",["FIN-05","FIN-08","FIN-09","TES-01"]],
  ["ventas/terceros",["LOG-01"]],
  ["ventas/sustitucion",["LOG-02"]],
  ["comisiones",["COM-01"]],
  ["recorrido",["FIN-04","CIE-01"]],
  ["interfaz",["UI-01","UI-02","UI-03","UI-04","UI-05","FIN-02"]],
];
const report = {
  bases:{lc:git(root),lp:git(paq)},
  scripts:Object.fromEntries(readdirSync(dir,{recursive:true}).filter(f=>f.endsWith(".mjs")).sort()
    .map(f=>[f.replaceAll("\\","/"),sha(readFileSync(path.join(dir,f)))])),
  estado:"en curso", resultados:[],
};
const save = ()=>writeFileSync(path.join(out,"regresion19.json"),JSON.stringify(report,null,2)+"\n");
for (const [name,ids] of steps) {
  const result = {nombre:name,hallazgos:ids,estado:"en curso"};
  report.resultados.push(result);
  save();
  try {
    const log = execFileSync(name==="interfaz"?process.execPath:"bun",[path.join(dir,name+".mjs")],
      {cwd:root,encoding:"utf8",windowsHide:true,stdio:["ignore","pipe","inherit"]});
    console.log(log.trim());
    result.detalle=log.trim().split(/\r?\n/).filter(line=>/^(FIN|TES|COM|CIE|LOG|UI)-\d+/.test(line));
    for (const id of ids) assert.ok(result.detalle.some(line=>line.includes(id)),"Falta evidencia de "+id);
    result.estado="aprobado";
    save();
  } catch (error) {
    result.estado=report.estado="fallido";
    save();
    throw error;
  }
}
report.hallazgos=new Set(steps.flatMap(([,ids])=>ids)).size;
assert.equal(report.hallazgos,19);
report.estado="aprobado";
save();
console.log("Comprobados los 19 hallazgos en ambos ERP.");
