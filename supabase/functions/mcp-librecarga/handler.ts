import { catalogoOperaciones, operar } from "./operaciones.ts";
import { consultar, descriptores, habilitadas, permiso } from "./lecturas.ts";
import { safeError, failure, type DiagnosticoFiscal } from "./errores.ts";
import { falloCuota } from "./cuota.ts";
import { listTools, toolCall, withLinks } from "./tools.ts";
import { salidaHerramienta } from "./privacy.ts";
import { ejecutarDocumento } from "./repDocumentos.ts";
import { ejecutarRep, habilitadoRep, type CanalRep } from "./repAcciones.ts";
import { agruparRep, habilitadoAgrupado } from "./repAgrupado.ts";
import { excedeCabecera, leerCuerpo } from "./cuerpo.ts";
import type { OAuthAccess } from "./oauth.ts";

type Data = Record<string, unknown>;
type ErrorHerramienta = { error?: unknown; diagnosticoFiscal?: DiagnosticoFiscal; retry_after?: number };
export type RespuestaHerramienta = ErrorHerramienta & { salida?: Data };
type Result = ErrorHerramienta & { data: Data | null; error?: string };
export type Invoke = (hash: string, action: string, args: Data) => Promise<Result>;
const modern = "2026-07-28";
const legacy = "2025-11-25";
const versions = [modern, legacy, "2025-06-18", "2025-03-26"];
const serverInfo = { name: "librecarga", version: "1.4.0" };
const capabilities = { tools: {} };

function object(value: unknown): value is Data {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

async function hash(token: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

type OAuthSession = OAuthAccess & { tools: (tools: { name: string; annotations: { readOnlyHint: boolean } }[]) => unknown[] };

function transport(req: Request, base: string) {
  const origin = req.headers.get("Origin");
  if (origin !== null && origin !== base) return new Response(null, { status: 403 });
  const headers = {
    "Access-Control-Allow-Origin": base,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type, MCP-Protocol-Version, Mcp-Method, Mcp-Name",
    "Cache-Control": "no-store",
    Vary: "Origin",
  };
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "POST")
    return new Response(null, { status: 405, headers: { ...headers, Allow: "POST, OPTIONS" } });
  return headers;
}

function autorizacionOAuth(oauth: OAuthSession) {
  const lecturas = oauth.lecturas ?? permiso();
  return { lecturas, write: oauth.write && !lecturas.modular };
}

async function authenticate(req: Request, invoke: Invoke, base: string, admiteXml: boolean, oauth?: OAuthSession) {
  const headers = transport(req, base);
  if (headers instanceof Response) return headers;
  const unauthorized = () =>
    new Response(null, { status: 401, headers: { ...headers, "WWW-Authenticate": 'Bearer realm="LibreCarga"' } });
  const token = /^Bearer (lc_mcp_[a-f0-9]{64})$/i.exec(req.headers.get("Authorization") ?? "")?.[1];
  if (!token && !oauth) return unauthorized();
  if (!/^application\/json(?:;|$)/i.test(req.headers.get("Content-Type") ?? ""))
    return new Response(null, { status: 415, headers });
  if (excedeCabecera(req, admiteXml)) return new Response(null, { status: 413, headers });
  if (oauth) return { ...autorizacionOAuth(oauth), headers, digest: "", base, invoke, oauth };
  if (!token) return unauthorized();
  const digest = await hash(token);
  const ctx = await invoke(digest, "contexto", {});
  if (ctx.error || typeof ctx.data?.preparar !== "boolean") return unauthorized();
  const lecturas = permiso(ctx.data);
  return { lecturas, write: ctx.data.preparar && !lecturas.modular, headers, digest, base, invoke, oauth };
}

type Canales = { canal?: CanalRep; operaciones?: Invoke };
function autorizados(write: boolean, oauth: OAuthSession | undefined, canales: Canales): Canales {
  if (!write) return {};
  return {
    canal: !oauth || oauth.rep ? canales.canal : undefined,
    operaciones: !oauth || oauth.operaciones ? canales.operaciones : undefined,
  };
}
type Access = Exclude<Awaited<ReturnType<typeof authenticate>>, Response> & Canales;
type Fail = (code: number, message: string, status?: number, data?: Data) => Response;
type Reply = (payload: Data) => Response;

function validProtocol(req: Request, params: Data, method: string, current: boolean) {
  const meta = object(params._meta) ? params._meta : {};
  if (!current) return meta["io.modelcontextprotocol/protocolVersion"] === undefined;
  return (
    meta["io.modelcontextprotocol/protocolVersion"] === modern &&
    object(meta["io.modelcontextprotocol/clientInfo"]) &&
    object(meta["io.modelcontextprotocol/clientCapabilities"]) &&
    req.headers.get("Mcp-Method") === method &&
    (method !== "tools/call" || req.headers.get("Mcp-Name") === params.name)
  );
}

function parseMessage(q: unknown, headers: HeadersInit) {
  const id = object(q) && (typeof q.id === "string" || Number.isSafeInteger(q.id)) ? q.id : null;
  const fail: Fail = (code, message, status = 400, data) =>
    Response.json({ jsonrpc: "2.0", id, error: { code, message, data } }, { status, headers });
  if (!object(q) || q.jsonrpc !== "2.0" || typeof q.method !== "string") return fail(-32600, "Mensaje inválido");
  const params = object(q.params) ? q.params : {};
  return { id, fail, params, method: q.method, notify: !("id" in q) && q.method.startsWith("notifications/") };
}

/** HTTP sin sesiones ni SSE. El Bearer sólo sirve para este recurso. */
export async function mcp(req: Request, invoke: Invoke, base = "https://librecarga.com", oauth?: OAuthSession, canales: Canales = {}) {
  const access = await authenticate(req, invoke, base, !!canales.canal?.agrupado && (!oauth || !!oauth.rep), oauth);
  if (access instanceof Response) return access;
  const { headers } = access;
  const permisos = autorizados(access.write, oauth, canales);
  const q = await leerCuerpo(req, () => habilitadoAgrupado(permisos.canal, access.digest))
    .catch(() => null);
  if (q === undefined) return new Response(null, { status: 413, headers });
  const message = parseMessage(q, headers);
  if (message instanceof Response) return message;
  const { id, fail, params, method, notify } = message;
  const protocol = req.headers.get("MCP-Protocol-Version");
  const current = protocol === modern;
  if (protocol && !versions.includes(protocol))
    return fail(-32022, "Versión no admitida", 400, { supported: versions });
  if (!validProtocol(req, params, method, current)) return fail(-32020, "Cabeceras y solicitud incompatibles");
  const cache = method === "server/discover" || method === "tools/list" ? { ttlMs: 0, cacheScope: "private" } : {};
  const result = (payload: Data) =>
    Response.json(
      {
        jsonrpc: "2.0",
        id,
        result: current
          ? {
              ...payload,
              ...cache,
              resultType: "complete",
              _meta: {
                ...(object(payload._meta) ? payload._meta : {}),
                "io.modelcontextprotocol/serverInfo": serverInfo,
              },
            }
          : payload,
      },
      { headers },
    );
  if (notify) return new Response(null, { status: 202, headers });
  if (id === null) return fail(-32600, "Se requiere id de solicitud");
  return dispatch(method, params, { ...access, ...permisos }, result, fail);
}

async function dispatch(method: string, params: Data, access: Access, result: Reply, fail: Fail) {
  switch (method) {
    case "initialize": {
      const version =
        typeof params.protocolVersion === "string" && versions.slice(1).includes(params.protocolVersion)
          ? params.protocolVersion
          : legacy;
      return result({ protocolVersion: version, capabilities, serverInfo });
    }
    case "server/discover":
      return result({ supportedVersions: versions, capabilities });
    case "ping":
      return result({});
    case "tools/list": {
      const actividad = await access.invoke(access.digest, "conectado", {});
      if (actividad.error === "MCP_ACCESO" || actividad.error === "MCP_OAUTH_ACCESS") {
        return new Response(null, {
          status: 401,
          headers: { ...access.headers, "WWW-Authenticate": access.oauth?.challenge ?? 'Bearer realm="LibreCarga"' },
        });
      }
      const originales = access.lecturas.modular ? [] :
        listTools(access.write, access.canal && await habilitadoRep(access.canal, access.digest),
          await habilitadoAgrupado(access.canal, access.digest));
      const tools = [...originales, ...descriptores(access.lecturas), ...await catalogoOperaciones(access.operaciones, access.digest)];
      return result({ tools: access.oauth?.tools(tools) ?? tools });
    }
    case "tools/call":
      return dispatchTool(params, access, result, fail);
    default:
      return fail(-32601, "Método no admitido", 200);
  }
}

async function documentoMcp(
  { canal, invoke, digest, base }: Access, accion: string, args: unknown, result: Reply, fail: Fail,
) {
  if (!canal) return fail(-32602, "Acceso no disponible", 200);
  const r = await ejecutarDocumento(canal, invoke, digest, accion, args);
  if (!r.data) return result(falloHerramienta(r, base));
  await invoke(digest, "conectado", {}).catch(() => undefined);
  // El XML sólo se entrega como recurso explícito. El recibo no contiene XML ni rutas.
  const content: Data[] = [{ type: "text", text: JSON.stringify(r.data) }];
  if ("recurso" in r && r.recurso) content.push({ type: "resource", resource: r.recurso });
  return result({ structuredContent: r.data, content });
}

function contenido(structuredContent: Data) {
  return { structuredContent, content: [{ type: "text", text: JSON.stringify(structuredContent) }] };
}

function perfilMcp(params: Data, oauth: OAuthSession, result: Reply, fail: Fail) {
  const args = params.arguments;
  if (args !== undefined && (!object(args) || Object.keys(args).length > 0)) {
    return fail(-32602, "Herramienta o argumentos no permitidos", 200);
  }
  return result(contenido({ id: oauth.profileId }));
}

function contestar(r: RespuestaHerramienta, base: string, result: Reply) {
  if (!r.salida) return result(falloHerramienta(r, base));
  return result(contenido(r.salida));
}

async function dispatchLectura(params: Data, access: Access, result: Reply, fail: Fail) {
  const { base, digest, invoke } = access;
  const operacion = await operar(params.name, params.arguments, access);
  if (operacion === null) return fail(-32602, "Herramienta o argumentos no permitidos", 200);
  if (operacion) {
    if (operacion.salida) await invoke(digest, "conectado", {}).catch(() => undefined);
    return contestar(operacion, base, result);
  }
  const lector = habilitadas(access.lecturas).find(t => t.name === params.name);
  if (lector) {
    const args = lector.schema.safeParse(params.arguments === undefined ? {} : params.arguments);
    if (!args.success) return fail(-32602, "Revisa los filtros e inicia de nuevo sin cursor", 200);
    const consulta = await consultar(lector, args.data, access);
    if (lector.name === "lc_auditar_embarques" && consulta.salida) {
      const capacidades = await catalogoOperaciones(access.operaciones, digest);
      return contestar({ salida: {
        ...consulta.salida,
        capacidades: { cierreMcp: capacidades.some(t => t.name === "lc_cerrar_embarque") },
      } }, base, result);
    }
    return contestar(consulta, base, result);
  }
  if (access.lecturas.modular) return fail(-32602, "Herramienta o argumentos no permitidos", 200);
  return undefined;
}

function falloHerramienta(r: ErrorHerramienta, base: string, oauth?: OAuthSession) {
  const { error, diagnosticoFiscal } = r;
  const retryAfter = falloCuota(r)?.retry_after;
  return {
    isError: true,
    structuredContent: failure(error, base, diagnosticoFiscal, retryAfter),
    content: [{ type: "text", text: safeError(typeof error === "string" ? error : undefined, retryAfter) }],
    ...(oauth && error === "MCP_OAUTH_ACCESS" ? { _meta: { "mcp/www_authenticate": [oauth.challenge] } } : {}),
  };
}

async function dispatchTool(params: Data, access: Access, result: Reply, fail: Fail) {
  const { write, digest, invoke, base, oauth, canal } = access;
  if (params.name === "lc_perfil" && oauth) return perfilMcp(params, oauth, result, fail);
  const lectura = await dispatchLectura(params, access, result, fail);
  if (lectura) return lectura;
  const call = toolCall(params.name, params.arguments, write, !!canal, !!canal?.agrupado);
  if (!call) return fail(-32602, "Herramienta o argumentos no permitidos", 200);
  if (call.action === "descargar_xml_rep" || call.action === "transferir_reps") {
    return documentoMcp(access, call.action, call.data, result, fail);
  }
  const response: Result = call.action === "rep_agrupado"
    ? await agruparRep(canal, invoke, digest, call.paso, call.data)
    : call.action === "fiscal" && canal
    ? await ejecutarRep(canal, invoke, digest, call.paso, call.data)
    : await invoke(digest, call.action, call.data);
  const code = response.error ?? response.data?.error;
  if (code || !response.data) return result(falloHerramienta({
    error: code, diagnosticoFiscal: response.diagnosticoFiscal, ...falloCuota(response),
  }, base, oauth));
  await invoke(digest, "conectado", {}).catch(() => undefined);
  const output = withLinks(salidaHerramienta(params.name, response.data, !!oauth), base);
  return result(contenido(output));
}
