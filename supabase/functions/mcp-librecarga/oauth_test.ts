import { exportJWK, generateKeyPair, SignJWT } from "npm:jose@6.2.18";
import { createOAuth } from "./oauth.ts";
import { mcp } from "./handler.ts";

const issuer = "https://id.example.test";
const client = "chatgpt-erp-lab";
const secondClient = "codex-erp-lab";
const resource = "https://mcp.example.test/functions/v1/mcp-librecarga/oauth/mcp";
const profileId = "4fd5183d-01ac-488f-9b84-d7a015923aad";
const secondProfile = "72499df9-9a3c-46eb-8138-aafef52128c2";
const context = "contexto";

function equal(actual: unknown, expected: unknown) {
  if (actual !== expected) throw new Error("Esperado " + expected + ", recibido " + actual);
}

Deno.test("OAuth exige la concesión fiscal además de preparar y del permiso por conexión", async () => {
  const { publicKey, privateKey } = await generateKeyPair("ES256");
  const publicJwk = { ...await exportJWK(publicKey), kid: "test-only", alg: "ES256", use: "sig" };
  const oauth = createOAuth({ resource, issuer, jwks: issuer + "/jwks", client, prepareEnabled: true }, "lc",
    () => Promise.resolve(Response.json({ keys: [publicJwk] })));
  for (const scope of ["lc.read", "lc.read lc.rep", "lc.read lc.prepare", "lc.read lc.prepare lc.rep", "lc.read lc.prepare lc.operaciones"]) {
    const token = await new SignJWT({ client_id: client, scope }).setProtectedHeader({ alg: "ES256", kid: "test-only" })
      .setIssuer(issuer).setAudience(resource).setSubject("operador").setIssuedAt().setExpirationTime("5m").sign(privateKey);
    const req = new Request(resource, { method: "POST", headers: {
      "Content-Type": "application/json", Authorization: "Bearer " + token,
    }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }) });
    const response = await oauth.route(req, () => Promise.resolve({ data: { profileId, scope: "prepare" } }), context,
      (grant, invoke) => mcp(req, (_hash, action, args) => invoke(action, args), "https://erp.example.test",
        { ...grant, tools: oauth.toolDescriptors }, {
          canal: {
            contexto: () => Promise.resolve({ habilitado: true }),
            ejecutar: () => Promise.reject(new Error("Descubrir herramientas no ejecuta operaciones")),
            agrupado: {
              contexto: () => Promise.resolve({ org: profileId, actor: secondProfile, acceso: profileId }),
              ejecutar: () => Promise.reject(new Error("El catálogo no timbra")),
            },
          },
          operaciones: (_hash, paso) => {
            equal(paso, "contexto");
            return Promise.resolve({ data: { permisos: ["cerrar", "atribuir_nc"] } });
          },
        }));
    const tools = (await response.json()).result.tools;
    const fiscal = tools.filter((t: { annotations: { destructiveHint: boolean } }) => t.annotations.destructiveHint);
    const cierre = tools.find((t: { name: string }) => t.name === "lc_cerrar_embarque");
    if (scope === "lc.read lc.prepare lc.operaciones") {
      equal(cierre.securitySchemes[0].scopes.join(" "), scope);
      equal(fiscal.length, 2);
    } else {
      equal(cierre, undefined);
      equal(fiscal.length, scope === "lc.read lc.prepare lc.rep" ? 3 : 0);
    }
    for (const name of ["lc_revisar_vinculos_nc", "lc_confirmar_vinculos_nc"]) {
      const t = tools.find((x: { name: string }) => x.name === name);
      if (scope === "lc.read lc.prepare lc.operaciones") {
        equal(t.securitySchemes[0].scopes.join(" "), scope);
        equal(t.annotations.readOnlyHint, name === "lc_revisar_vinculos_nc");
      } else equal(t, undefined);
    }
    for (const name of ["lc_descargar_xml_rep", "lc_transferir_reps_librepaq",
      "lc_previsualizar_rep_agrupado", "lc_timbrar_rep_agrupado", "lc_consultar_rep_agrupado"]) {
      const t = tools.find((x: { name: string }) => x.name === name);
      if (scope === "lc.read lc.prepare lc.rep") equal(t.securitySchemes[0].scopes.join(" "), scope);
      else equal(t, undefined);
    }
    const archivo = tools.find((t: { name: string }) => t.name === "lc_archivar_xml_boveda");
    if (scope.includes("lc.prepare")) {
      equal(archivo.annotations.openWorldHint, true);
      equal(archivo.securitySchemes[0].scopes.join(" "), "lc.read lc.prepare");
      equal(archivo._meta.securitySchemes[0].scopes.join(" "), "lc.read lc.prepare");
    } else equal(archivo, undefined);
    for (const t of fiscal) equal(t.securitySchemes[0].scopes.join(" "), scope);
  }
});

Deno.test("OAuth MCP descubre el recurso y valida audiencia, cliente, concesión y permisos", async () => {
  const { publicKey, privateKey } = await generateKeyPair("ES256");
  const publicJwk = { ...await exportJWK(publicKey), kid: "test-only", alg: "ES256", use: "sig" };
  const keys = () => Promise.resolve(Response.json({ keys: [publicJwk] }));
  const oauth = createOAuth({ resource, issuer, jwks: issuer + "/jwks", client: [client, secondClient], prepareEnabled: false }, "lc", keys);
  const token = (audience: string|string[], scope: string, subject = "operator", clientId = client, exp = "10m") =>
    new SignJWT({ client_id: clientId, scope })
      .setProtectedHeader({ alg: "ES256", kid: "test-only", typ: "at+jwt" })
      .setIssuer(issuer).setAudience(audience).setSubject(subject).setIssuedAt().setExpirationTime(exp).sign(privateKey);
  let calls = 0;
  let revoked = false;
  async function hit(req: Request) {
    return await oauth.route(req, async (user, action) => {
      calls++;
      if (revoked || user.subject !== "operator") return { data: null, error: "MCP_OAUTH_ACCESS" };
      equal(user.prepare, false);
      if (action === "conectado") return { data: { ok: true } };
      equal(action, context);
      return { data: { profileId: user.client === client ? profileId : secondProfile, scope: "prepare" } };
    }, context, (grant, invoke) => mcp(req, (_digest, action, args) => invoke(action,args), "https://erp.example.test", {
      ...grant, tools: oauth.toolDescriptors,
    }));
  }
  const post = (bearer?: string, method = "tools/list", params = {}, url = resource) => {
    const headers = new Headers({ "Content-Type": "application/json" });
    if (bearer) headers.set("Authorization", "Bearer " + bearer);
    return hit(new Request(url, { method: "POST", headers,
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    }));
  };

  const challenge = await post();
  equal(challenge.status, 401);
  const metadata = /resource_metadata="([^"]+)"/.exec(challenge.headers.get("WWW-Authenticate") ?? "")?.[1];
  if (!metadata) throw new Error("Falta el recurso protegido");
  equal(oauth.matches(new URL(metadata).pathname), true);
  const proof = await (await hit(new Request(metadata))).json();
  equal(proof.resource, resource);
  equal(proof.authorization_servers[0], issuer);
  equal(proof.scopes_supported[0], "lc.read");

  for (const wrong of [
    await token("https://other-erp.example.test/oauth/mcp", "lc.read"),
    await token([resource, "https://other-erp.example.test/oauth/mcp"], "lc.read"),
    await token(resource, "lc.read", "operator", "other-client"),
    await token(resource, "lc.read", "operator", client, "30 seconds ago"),
  ]) equal((await post(wrong)).status, 401);
  equal((await post(await token(resource, "lc.prepare"))).status, 403);
  equal(calls, 0);
  equal((await post(await token(resource, "lc.read", "other-operator"))).status, 401);

  const valid = await token(resource, "lc.read lc.prepare");
  const listed = await post(valid);
  equal(listed.status, 200);
  const result = await listed.json();
  equal(result.result.tools.length > 1, true);
  for (const tool of result.result.tools) {
    equal(tool.securitySchemes[0].type, "oauth2");
    equal(tool._meta.securitySchemes[0].scopes[0], "lc.read");
    equal(tool.annotations.readOnlyHint, true);
  }
  equal(result.result.tools.find((tool: { name: string }) => tool.name === "lc_perfil")._meta["openai/profile"], true);
  const params = { name: "lc_perfil", arguments: {} };
  const pathInterno = resource.replace("/functions/v1/", "/");
  const tokenInterno = await post(valid, "tools/call", params, pathInterno);
  equal((await tokenInterno.json()).result.structuredContent.id, profileId);
  for (const grant of [valid, await token(resource, "lc.read")]) {
    const response = await (await post(grant, "tools/call", params)).json();
    equal(response.result.structuredContent.id, profileId);
  }
  const second = await post(await token(resource, "lc.read", "operator", secondClient), "tools/call", params);
  equal((await second.json()).result.structuredContent.id, secondProfile);
  revoked = true;
  equal((await post(valid, "tools/call", params)).status, 401);
});

Deno.test("La ruta interna de Supabase conserva el recurso OAuth público", async () => {
  const oauth = createOAuth({ resource, issuer, jwks: issuer + "/jwks", client, prepareEnabled: false }, "lc");
  const url = new URL(resource);
  const nested = url.pathname.replace(/^\/functions\/v1/, "");
  const suffix = "/.well-known/oauth-protected-resource";
  const verification = async (path: string, method: string) => oauth.route(
    new Request(url.origin + path, { method }),
    () => Promise.reject(new Error("La ruta de descubrimiento no debe consultar permisos")),
    context,
    () => Promise.reject(new Error("La ruta de descubrimiento no debe llamar MCP")),
  );

  equal(oauth.matches(nested), true);
  equal(oauth.matches(nested + suffix), true);
  equal(oauth.matches("/unexpected" + nested), false);
  const challenge = await verification(nested, "POST");
  equal(challenge.status, 401);
  equal(challenge.headers.get("WWW-Authenticate"), 'Bearer resource_metadata="' + resource + suffix + '"');
  const metadata = await verification(nested + suffix, "GET");
  equal(metadata.status, 200);
  equal((await metadata.json()).resource, resource);
  const preflight = await verification(nested, "OPTIONS");
  equal(preflight.status, 204);
  equal(preflight.headers.get("Allow"), "POST, OPTIONS");
  equal((await verification(nested + suffix, "OPTIONS")).headers.get("Allow"), "GET, OPTIONS");
  equal((await verification(nested + suffix, "POST")).status, 405);
  equal((await verification("/unexpected" + nested, "POST")).status, 404);
});
