import catalogo from "../../../supabase/functions/mcp-librecarga/catalogo.fixture.json" with { type: "json" };
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { setTimeout as pausa } from "node:timers/promises";
import { sql } from "../local-docker.mjs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { address, call, fixture } from "../local-fixtures.mjs";
import { out, url } from "../browser/apps.mjs";
import { waitForRolePort } from "../browser/role-port.mjs";
import { jwt } from "../local-config.mjs";

export async function edge(name, simulator, report) {
  const key = name === "mcp-librepaq" ? "lp":"lc";
  const db = address(key);
  const allowed = ["127.0.0.1:0",new URL(db).host];
  if (simulator) {
    const target = new URL(simulator);
    assert.equal(target.hostname,"127.0.0.1");
    allowed.push(target.host);
  }
  const entry = pathToFileURL(path.resolve(out,"rep",name+".mjs")).href;
  const args = ["run","--no-config","--cached-only","--no-prompt","--allow-env","--allow-read="+path.resolve(out,"rep",name+".mjs"),
    "--allow-net="+allowed.join(","),path.resolve(import.meta.dirname,"deno.mjs"),entry,db];
  if (simulator) args.push(simulator);
  const child = spawn(process.env.PUENTE_DENO || "deno",args,{
    windowsHide:true, stdio:["ignore","ignore","pipe"],
    env:{ PATH:process.env.PATH, SystemRoot:process.env.SystemRoot,TEMP:process.env.TEMP,LOCALAPPDATA:process.env.LOCALAPPDATA,
      SUPABASE_URL:db, SUPABASE_ANON_KEY:jwt("anon"), SUPABASE_SERVICE_ROLE_KEY:jwt("service_role"),
      LC_MCP_LOCAL_ORIGIN:url("lc"), LP_MCP_LOCAL_ORIGIN:"http://127.0.0.1:58541",
      FACTURAPI_KEY_REP_TEST:"sk_test_ficticio",CORS_EXTRA_ORIGINS:url(key) },
  });
  child.stderr.on("data",b=>{
    if (String(b).includes("SALIDA_BLOQUEADA")) report.salidas++;
    if (process.env.PUENTE_REP_DEBUG) console.error(String(b).slice(0,800));
  });
  try {
    const port = await waitForRolePort(child);
    return { port, stop:()=>child.kill() };
  } catch(e) {child.kill(); throw e;}
}
// Las suites se ejecutan en serie con la misma persona. Al iniciar o agotar
// la reserva, consultar la ventana real de check_ratelimit antes de enviar.
export function cuotaRep(leer) {
  let disponibles = 0;
  return nombre => {
    const costo = nombre.startsWith("lc_preparar_") || /_(timbrar|cancelar|actualizar)_/.test(nombre) ? 2 : 1;
    let espera = 0;
    if (disponibles < costo) {
      const [usadas, restanteMs] = leer();
      disponibles = 60 - usadas;
      if (disponibles < costo) {
        espera = restanteMs;
        disponibles = 60;
      }
    }
    disponibles -= costo;
    return espera;
  };
}

export async function conectar(key, port, actor, report, stops, fiscal = false) {
  const lc = key === "lc";
  const body = lc ? {p_org:fixture.org,p_accion:"crear",p_datos:{preparar:true,nombre:"Laboratorio REP"}} :
    {p_company:fixture.company,p_action:"issue",p_id:null,p_scope:"read",p_name:"Laboratorio REP"};
  const r = await call(key,"/rest/v1/rpc/"+(lc?"mcp_erp":"erp27_mcp_connections"),{
    method:"POST",token:actor.access_token,body,headers:{Connection:"close"},
  });
  assert.equal(r.status,200,String(r.data?.message));
  stops.push(async()=>{
    const id = r.data.id;
    const reply = await call(key,"/rest/v1/rpc/"+(lc?"mcp_erp":"erp27_mcp_connections"),{
      method:"POST",token:actor.access_token,headers:{Connection:"close"},body:lc ?
        {p_org:fixture.org,p_accion:"revocar",p_datos:{id}} :
        {p_company:fixture.company,p_action:"revoke",p_id:id,p_scope:null,p_name:null},
    });
    assert.equal(reply.status,200,"Revocación de clave sintética");
  });
  const token = lc ? r.data.token : r.data.secret;
  assert.match(token,/^(lc|lp)_mcp_[a-f0-9]{64}$/);
  let id=0;
  const send = async(method,params) => {
    const http = await fetch(`http://127.0.0.1:${port}/mcp`,{
      method:"POST",redirect:"error",headers:{ "Content-Type":"application/json", Authorization:"Bearer "+token,
        Accept:"application/json, text/event-stream","MCP-Protocol-Version":"2025-11-25" },
      body:JSON.stringify({jsonrpc:"2.0",method,params,...(method==="notifications/initialized"?{}:{id:++id})}),
      signal:AbortSignal.timeout(30000),
    });
    if(http.status===202)return;
    assert.equal(http.status,200,method);
    const {result,error}=await http.json();
    assert.ok(!error,JSON.stringify(error));
    return result;
  };
  const handshake = await send("initialize",{protocolVersion:"2025-11-25",capabilities:{},clientInfo:{name:"qa-ag78",version:"1.0"}});
  assert.equal(handshake.protocolVersion,"2025-11-25");
  await send("notifications/initialized",{});
  const listado=await send("tools/list",{});
  assert.ok(!listado.tools.some(t=>/timbrar|cancelar|autorizar/.test(t.name)));
  if (lc && !report.legacy) {
    const preparacion = listado.tools.map(t => t.name).sort();
    assert.deepEqual(preparacion, [...catalogo.lectura,...catalogo.preparacion].sort());
    report.catalogo = { preparacion };
  }
  if (lc && fiscal) {
    assert.equal(report.legacy, false, "Las validaciones fiscales requieren el catálogo vigente");
    const permiso=await call("lc","/rest/v1/rpc/mcp_permiso_rep",{
      method:"POST", token:actor.access_token, headers:{Connection:"close"},
      body:{p_org:fixture.org,p_acceso:r.data.id,p_habilitado:true},
    });
    assert.equal(permiso.status,200,String(permiso.data?.message));
    assert.ok(permiso.data.accesos.includes(r.data.id));
    const opciones=await send("tools/list",{});
    const completo = opciones.tools.map(t => t.name).sort();
    assert.deepEqual(completo, [...catalogo.lectura,...catalogo.preparacion,...catalogo.rep].sort());
    assert.deepEqual(opciones.tools.filter(t=>t.annotations.destructiveHint).map(t=>t.name).sort(),
      ["lc_cancelar_original_rep","lc_timbrar_sustituto_rep"]);
    report.catalogo.completo = completo;
  }
  report.esperaCuotaMs ??= 0;
  const reservar = cuotaRep(() => {
    assert.match(actor.user.id, /^[a-f0-9-]{36}$/);
    // Sólo lectura en la base efímera. Conservar un segundo de margen al vencer la ventana.
    const fila = sql("lc", `SELECT json_build_array(count, ceil(61000 - 1000 * extract(epoch FROM now() - window_start)))
      FROM public.ratelimit_buckets WHERE bucket_key = 'mcp:${fixture.org}:${actor.user.id}'
        AND window_start >= now() - interval '60 seconds'`);
    return fila ? JSON.parse(fila) : [0, 0];
  });
  return async(name,args)=>{
    const espera = lc ? reservar(name) : 0;
    if (espera) {
      await pausa(espera);
      report.esperaCuotaMs += espera;
    }
    const res = await send("tools/call",{name,arguments:args});
    const data = res.structuredContent;
    report.mcp.push({name, error:res.isError===true, fase:data?.fase, estado:data?.estadoPropuesta,
      puedePreparar:data?.puedePreparar, esperaRevision:data?.requiereRevisionHumana});
    if(res.isError) throw Object.assign(Error(name+" "+res.content[0].text.slice(0,200)), { code:data?.error });
    return data;
  };
}
