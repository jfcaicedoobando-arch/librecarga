import { listTools, toolCall, withLinks } from "./tools.ts";
import { oauthToolOutput } from "./privacy.ts";
import type { OAuthAccess } from "./oauth.ts";

type Data = Record<string, unknown>;
type Result = { data: Data | null; error?: string };
export type Invoke = (hash: string, action: string, args: Data) => Promise<Result>;
const modern = "2026-07-28";
const legacy = "2025-11-25";
const versions = [modern, legacy, "2025-06-18", "2025-03-26"];
const serverInfo = { name: "librecarga", version: "1.0.0" };
const capabilities = { tools: {} };
const MAX_BYTES = 16_384;

function object(value: unknown): value is Data {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

async function body(req: Request) {
  const reader = req.body?.getReader();
  if (!reader) return null;
  const buffer = new Uint8Array(MAX_BYTES);
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (size + value.byteLength > MAX_BYTES) {
      await reader.cancel();
      return null;
    }
    buffer.set(value, size);
    size += value.byteLength;
  }
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(buffer.subarray(0, size)));
}

async function hash(token: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function safeError(code?: string) {
  switch (code) {
    case "MCP_EXISTENTE":
      return "Ya hay un registro posible. Revisa el movimiento y propone sólo el vínculo.";
    case "MCP_AMBIGUA":
      return "Revisa la referencia, las coincidencias y las aclaraciones en LibreCarga.";
    case "MCP_PERIODO":
      return "Fecha futura o periodo cerrado.";
    case "MCP_FACTURA":
      return "Revisa la factura, su aprobación, fecha, moneda y saldo.";
    case "MCP_IMPORTE":
      return "Verifica la cuenta, saldo, signo, moneda y tipo de cambio.";
    case "MCP_CLAVE":
      return "La clave corresponde a otro intento. Recupera la propuesta original.";
    case "MCP_LIMITE":
      return "Se alcanzó el límite. Espera un minuto.";
    case "MCP_VERSION":
      return "El estado cambió de versión. Consulta la cobertura y reinicia la revisión.";
    case "MCP_PROYECCION":
      return "Las filas del auxiliar difieren de la lectura verificada. Revisa el estado en LibreCarga.";
    case "MCP_RANGO":
      return "Revisa la cuenta y limita el rango al periodo solicitado.";
    default:
      return "No se completó la solicitud. Verifica el acceso y los datos en LibreCarga.";
  }
}

type OAuthSession = OAuthAccess & { tools: (tools: ReturnType<typeof listTools>) => unknown[] };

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

async function authenticate(req: Request, invoke: Invoke, base: string, oauth?: OAuthSession) {
  const headers = transport(req, base);
  if (headers instanceof Response) return headers;
  const unauthorized = () =>
    new Response(null, { status: 401, headers: { ...headers, "WWW-Authenticate": 'Bearer realm="LibreCarga"' } });
  const token = /^Bearer (lc_mcp_[a-f0-9]{64})$/i.exec(req.headers.get("Authorization") ?? "")?.[1];
  if (!token && !oauth) return unauthorized();
  if (!/^application\/json(?:;|$)/i.test(req.headers.get("Content-Type") ?? ""))
    return new Response(null, { status: 415, headers });
  if (Number(req.headers.get("Content-Length")) > MAX_BYTES) return new Response(null, { status: 413, headers });
  if (oauth) return { write: oauth.write, headers, digest: "", base, invoke, oauth };
  if (!token) return unauthorized();
  const digest = await hash(token);
  const ctx = await invoke(digest, "contexto", {});
  if (ctx.error || typeof ctx.data?.preparar !== "boolean") return unauthorized();
  return { write: ctx.data.preparar, headers, digest, base, invoke, oauth };
}

type Access = Exclude<Awaited<ReturnType<typeof authenticate>>, Response>;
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
export async function mcp(req: Request, invoke: Invoke, base = "https://librecarga.com", oauth?: OAuthSession) {
  const access = await authenticate(req, invoke, base, oauth);
  if (access instanceof Response) return access;
  const { headers } = access;
  const q: unknown = await body(req).catch(() => null);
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
  return dispatch(method, params, access, result, fail);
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
      const tools = listTools(access.write);
      return result({ tools: access.oauth?.tools(tools) ?? tools });
    }
    case "tools/call":
      return dispatchTool(params, access, result, fail);
    default:
      return fail(-32601, "Método no admitido", 200);
  }
}

async function dispatchTool(params: Data, { write, digest, invoke, base, oauth }: Access, result: Reply, fail: Fail) {
  if (params.name === "lc_perfil" && oauth) {
    const args = params.arguments;
    if (args !== undefined && (!object(args) || Object.keys(args).length > 0)) {
      return fail(-32602, "Herramienta o argumentos no permitidos", 200);
    }
    const profile = { id: oauth.profileId };
    return result({ structuredContent: profile, content: [{ type: "text", text: JSON.stringify(profile) }] });
  }
  const call = toolCall(params.name, params.arguments, write);
  if (!call) return fail(-32602, "Herramienta o argumentos no permitidos", 200);
  const response = await invoke(digest, call.action, call.data);
  const code = response.error ?? response.data?.error;
  if (code || !response.data)
    return result({
      isError: true,
      structuredContent: failure(code),
      content: [{ type: "text", text: safeError(typeof code === "string" ? code : undefined) }],
      ...(oauth && code === "MCP_OAUTH_ACCESS" ? { _meta: { "mcp/www_authenticate": [oauth.challenge] } } : {}),
    });
  await invoke(digest, "conectado", {}).catch(() => undefined);
  const output = withLinks(
    oauth || params.name === "lc_consultar_banco" ? oauthToolOutput(params.name, response.data) : response.data,
    base,
  );
  return result({ structuredContent: output, content: [{ type: "text", text: JSON.stringify(output) }] });
}

function failure(code: unknown) {
  const known = [
    "MCP_ACCESO",
    "MCP_OAUTH_ACCESS",
    "MCP_DATOS",
    "MCP_CLAVE",
    "MCP_AMBIGUA",
    "MCP_REVISAR",
    "MCP_EXISTENTE",
    "MCP_PERIODO",
    "MCP_FACTURA",
    "MCP_IMPORTE",
    "MCP_VERSION",
    "MCP_PROYECCION",
    "MCP_RANGO",
    "MCP_LIMITE",
  ];
  const error = typeof code === "string" && known.includes(code) ? code : "MCP_ERROR";
  return {
    error,
    retryable: error === "MCP_LIMITE",
    nextAction:
      error === "MCP_VERSION"
        ? "refresh"
        : error === "MCP_LIMITE"
          ? "wait"
          : error === "MCP_RANGO"
            ? "narrow"
            : "review_in_erp",
  };
}
