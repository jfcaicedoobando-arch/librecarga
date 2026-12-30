// Sólo el emisor ficticio está simulado. Deno verifica la firma, audiencia y permisos
// en el mismo entrypoint que se entrega. No hay destino de red para el emisor.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { address } from "../local-fixtures.mjs";
import { jwt } from "../local-config.mjs";
import { paq, sql } from "../local-docker.mjs";
import { out } from "../browser/apps.mjs";
import { waitForRolePort } from "../browser/role-port.mjs";
import { local } from "./lab.mjs";

const issuer = "https://issuer.example.test";
const client = "contabilidad-qa";
const resource = "https://lp.example.test/oauth/mcp";
const { generateKeyPair, exportJWK, SignJWT } = createRequire(path.resolve(paq, "package.json"))("jose");
export async function startEdge(stats, disabled = false) {
  const keys = await generateKeyPair("ES256");
  const jwk = { ...(await exportJWK(keys.publicKey)), kid: "lab", alg: "ES256", use: "sig" };
  const entry = path.resolve(out, "rep", "mcp-librepaq.mjs");
  const db = local(address("lp"));
  const args = [
    "run",
    "--no-config",
    "--cached-only",
    "--no-prompt",
    "--allow-env",
    "--allow-read=" + entry,
    "--allow-net=127.0.0.1:0," + db.host,
    path.resolve(import.meta.dirname, "network.mjs"),
    pathToFileURL(entry).href,
    db.origin,
  ];
  const child = spawn(process.env.PUENTE_DENO || "deno", args, {
    windowsHide: true,
    stdio: ["ignore", "ignore", "pipe"],
    env: {
      PATH: process.env.PATH,
      SUPABASE_URL: db.origin,
      SUPABASE_ANON_KEY: jwt("anon"),
      SUPABASE_SERVICE_ROLE_KEY: jwt("service_role"),
      LP_MCP_LOCAL_ORIGIN: local("http://127.0.0.1:58541").origin,
      LP_MCP_ACCOUNTING_DISABLED: String(disabled),
      LP_MCP_OAUTH_RESOURCE: resource,
      LP_MCP_OAUTH_ISSUER: issuer,
      LP_MCP_OAUTH_JWKS: issuer + "/keys",
      LP_MCP_OAUTH_CLIENT_ID: client,
      LP_MCP_OAUTH_PREPARE: "true",
      QA_JWKS: JSON.stringify({ keys: [jwk] }),
    },
  });
  child.stderr.on("data", (s) => {
    if (String(s).includes("SALIDA_BLOQUEADA")) stats.salidas++;
  });
  try {
    const port = await waitForRolePort(child);
    async function authorize(id) {
      assert.match(id, /^[a-f0-9-]{36}$/);
      sql(
        "lp",
        `BEGIN;
        UPDATE erp27_mcp_keys SET access_method='oauth' WHERE id='${id}';
        INSERT INTO erp27_mcp_oauth_keys(issuer,subject,client_id,key_id) VALUES('${issuer}','${id}','${client}','${id}');COMMIT;`,
      );
    }
    async function token(id, prepare) {
      return await new SignJWT({ scope: prepare ? "lp.read lp.prepare" : "lp.read", client_id: client })
        .setProtectedHeader({ alg: "ES256", kid: "lab" })
        .setIssuer(issuer)
        .setSubject(id)
        .setAudience(resource)
        .setIssuedAt()
        .setExpirationTime("55m")
        .sign(keys.privateKey);
    }
    return { port, authorize, token, stop: () => child.kill() };
  } catch (error) {
    child.kill();
    throw error;
  }
}
