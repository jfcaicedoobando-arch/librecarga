import assert from "node:assert/strict";
import { generateKeyPairSync, sign, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";
import path from "node:path";
import { address, call } from "../local-fixtures.mjs";
import { jwt } from "../local-config.mjs";
import { out, url } from "../browser/apps.mjs";
import { waitForRolePort } from "../browser/role-port.mjs";

const emisor = "https://identidad.example.invalid";
const audiencia = "https://lc.example.invalid/functions/v1/mcp-librecarga/oauth/mcp";
const cliente = "lector-local";
const clave = generateKeyPairSync("rsa", { modulusLength: 2048 });
const publica = { ...clave.publicKey.export({ format: "jwk" }), use: "sig", kid: "pruebas", alg: "RS256" };

export async function iniciarMcp(key, red, terminar, alcance) {
  const db = address(key==="corte"?"lp":key);
  const name = { lc:"mcp-librecarga", lp:"mcp-librepaq", corte:"librecarga" }[key];
  const destinos = alcance ? [alcance.corte,alcance.lp].map(u=>{
    assert.match(u,/^http:\/\/127\.0\.0\.1:\d+$/);
    return ","+new URL(u).host;
  }).join("") : "";
  const entry = path.resolve(out, "rep", name + ".mjs");
  const child = spawn(process.env.PUENTE_DENO || "deno", [
    "run","--no-config","--cached-only","--no-prompt","--allow-env","--allow-read=" + entry,
    "--allow-net=127.0.0.1:0," + new URL(db).host + destinos, path.join(import.meta.dirname, "deno.mjs"),
    pathToFileURL(entry).href,db,
  ], {
    stdio: ["ignore","ignore","pipe"],
    env: { ...(alcance && { LIBREPAQ_URL:alcance.corte+"/functions/v1/librecarga",QA_RECEPTOR:alcance.lp,
        LC_MCP_LP_LECTURA:JSON.stringify([alcance.lectura]) }),
      PATH: process.env.PATH, DENO_NO_UPDATE_CHECK: "1", SUPABASE_URL: db, SUPABASE_ANON_KEY: jwt("anon"),
      SUPABASE_SERVICE_ROLE_KEY: jwt("service_role"), LC_MCP_LOCAL_ORIGIN: url("lc"),
      LP_MCP_LOCAL_ORIGIN: "http://127.0.0.1:58541", LC_MCP_OAUTH_ISSUER: emisor,
      LC_MCP_OAUTH_RESOURCE: audiencia, LC_MCP_OAUTH_JWKS: emisor + "/jwks", LC_MCP_OAUTH_CLIENT_ID: cliente,
      LC_MCP_OAUTH_PREPARE: "false", QA_CLAVES_PUBLICAS: JSON.stringify({ keys: [publica] }) },
  });
  terminar.push(async () => {
    if (child.exitCode !== null || child.signalCode) throw Error("El MCP terminó antes de tiempo");
    const salida = once(child, "close");
    child.kill();
    await salida;
  });
  createInterface({ input: child.stderr }).on("line", line => {
    if (line.startsWith("QA_RED ")) {
      const contador = line.slice(7);
      assert(Object.hasOwn(red, contador));
      red[contador]++;
    }
  });
  const port = await waitForRolePort(child, 30000);
  return "http://127.0.0.1:" + port;
}

export async function erp(usuario, accion, datos, status = 200) {
  const r = await call("lc", "/rest/v1/rpc/mcp_erp", {
    method: "POST", token: usuario.sesion.access_token,
    body: { p_org: usuario.org, p_accion: accion, p_datos: datos },
  });
  assert.equal(r.status, status, "mcp_erp " + accion + " " + (r.data?.message ?? r.status));
  return r.data;
}

export async function altaOAuth(usuario) {
  const ahora = Math.floor(Date.now()/1000);
  const sujeto = "sintetico-" + randomUUID();
  const r = await call("lc", "/rest/v1/rpc/mcp_oauth_alta", {
    method: "POST", token: jwt("service_role"),
    body: { p_org: usuario.org, p_actor: usuario.sesion.user.id, p_issuer: emisor, p_subject: sujeto,
      p_client: cliente, p_prepare: false, p_vence: new Date((ahora+3600)*1000).toISOString() },
  });
  assert.equal(r.status, 200, "Alta OAuth local " + (r.data?.message ?? r.status));
  const b64 = o => Buffer.from(JSON.stringify(o)).toString("base64url");
  const body = b64({ alg: "RS256", kid: publica.kid }) + "." + b64({
    iss: emisor, aud: audiencia, sub: sujeto, client_id: cliente,
    scope: "lc.read", iat: ahora, exp: ahora + 3600,
  });
  const token = body + "." + sign("RSA-SHA256", Buffer.from(body), clave.privateKey).toString("base64url");
  return { id: r.data, token };
}
