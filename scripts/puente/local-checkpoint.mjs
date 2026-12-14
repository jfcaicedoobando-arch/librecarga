/** Guarda un entorno ya verificado antes de crear otro desde cero.
 * Conserva contenedores, catálogos y datos. Sólo admite el laboratorio propio.
 */
import assert from "node:assert/strict";
import { docker } from "./local-docker.mjs";
const name=process.argv[2];
if(!/^[a-z0-9-]{1,24}$/.test(name??"")) throw Error("Indica un nombre de checkpoint, p. ej. antes-final");
const targets=[];
for(const key of ["lc","lp"]) {
  for(const svc of ["gateway","edge","storage","rest","auth","db"]) {
    const from="pc-"+key+"-"+svc, to=from+"-"+name;
    const item=docker(["container","inspect","--format", '{{index .Config.Labels "dev.librecarga.puente-contable"}}', from],{ignore:true});
    if(item.status) continue;
    assert.equal(item.stdout.trim(),"local-v1","Contenedor ajeno: "+from);
    if(!docker(["container","inspect","--format","{{.Name}}",to],{ignore:true}).status) throw Error("Checkpoint ocupado: "+to);
    targets.push({from,to});
  }
}
for(const {from,to} of targets){ docker(["stop",from]); docker(["rename",from,to]); }
console.log("Entorno anterior conservado",name,targets.length,"contenedores.");
