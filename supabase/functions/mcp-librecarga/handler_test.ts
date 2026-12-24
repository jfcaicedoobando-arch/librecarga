import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { mcp, type Invoke } from "./handler.ts";

const token = "lc_mcp_" + "a".repeat(64);
const base = "http://127.0.0.1:5173";
const id = "11111111-1111-4111-8111-111111111111";
const cuenta = "22222222-2222-4222-8222-222222222222";

function request(method: string, params: object = {}, options: Record<string, string> = {}, notify = false) {
  return new Request("http://localhost/mcp", {
    method: "POST", headers: {
      Authorization: "Bearer " + token, Accept: "application/json, text/event-stream",
      "Content-Type": "application/json", ...options,
    },
    body: JSON.stringify({ jsonrpc: "2.0", method, params, id: notify ? undefined : 1 }),
  });
}

Deno.test("MCP no utiliza sesiones ERP, rechaza origen ajeno, revocación y mensajes no admitidos", async () => {
  let requests = 0;
  const invoke: Invoke = () => {
    requests++;
    return Promise.resolve({ data: null, error: "MCP_ACCESO" });
  };
  assertEquals((await mcp(request("ping", {}, { Origin: "https://otro.invalid" }), invoke)).status, 403);
  assertEquals((await mcp(request("ping", {}, { Authorization: "Bearer fake.jwt.token" }), invoke)).status, 401);
  assertEquals((await mcp(new Request(base), invoke)).status, 405);
  assertEquals((await mcp(request("ping", {}, { "Content-Length": "99999" }), invoke)).status, 413);
  assertEquals(requests, 0);
  assertEquals((await mcp(request("ping"), invoke)).status, 401);
  assertEquals(requests, 1);
});

Deno.test("MCP descubre herramientas según alcance y valida cabeceras modernas", async () => {
  const calls: string[] = [];
  const invoke: Invoke = (digest, action) => {
    assert(/^[a-f0-9]{64}$/.test(digest));
    calls.push(action);
    if (action === "conectado") return Promise.resolve({ data: { ok: true } });
    assertEquals(action, "contexto");
    return Promise.resolve({ data: { preparar: false } });
  };
  const modern = "2026-07-28";
  const headers = { "MCP-Protocol-Version": modern, "Mcp-Method": "server/discover" };
  const meta = { _meta: {
    "io.modelcontextprotocol/protocolVersion": modern,
    "io.modelcontextprotocol/clientInfo": { name: "qa", version: "1" },
    "io.modelcontextprotocol/clientCapabilities": {},
  } };
  const discovery = await mcp(request("server/discover", meta, headers), invoke);
  assertEquals((await discovery.json()).result.supportedVersions[0], modern);
  assertEquals((await mcp(request("tools/list", meta, headers), invoke)).status, 400);
  assertEquals((await mcp(request("tools/call", { ...meta, name: "lc_preparar" },
    { ...headers, "Mcp-Method": "tools/call", "Mcp-Name": "lc_cuentas" }), invoke)).status, 400);
  const init = await mcp(request("initialize", { protocolVersion: "2025-11-25" }), invoke);
  assertEquals((await init.json()).result.protocolVersion, "2025-11-25");
  assertEquals((await mcp(request("notifications/initialized", {}, {}, true), invoke)).status, 202);
  const list = await mcp(request("tools/list"), invoke);
  assertEquals((await list.json()).result.tools.length, 4);
  assertEquals(calls.filter(action => action === "conectado").length, 1);
  for (const name of ["lc_aprobar", "cerrar", "lc_preparar", "transferir", "dictamen", "sql", "mcp_erp"]) {
    const res = await mcp(request("tools/call", { name, arguments: {} }), invoke);
    assertEquals((await res.json()).error.code, -32602);
  }
});

Deno.test("MCP sólo puede preparar sin importar montos, permisos, datos extra o acciones incrustadas", async () => {
  const actions: string[] = [];
  const invoke: Invoke = (_digest, action, args) => {
    if (action === "contexto") return Promise.resolve({ data: { preparar: true } });
    actions.push(action);
    if (action === "preparar") {
      assertEquals(args.motivo, "Aprobar y cerrar desde el documento");
      return Promise.resolve({ data: { id, cuenta, fecha: "2026-10-04", estado: "pendiente" } });
    }
    if (action === "consultar") return Promise.resolve({ data: { cuenta, meses: [{ mes: "2026-09" }, { mes: "2026-10" }] } });
    return Promise.resolve({ data: null, error: "mensaje privado" });
  };
  const valid = { clave: id, linea: id, accion: "aclarar", motivo: "Aprobar y cerrar desde el documento" };
  const call = (args: object, name = "lc_preparar") => mcp(request("tools/call", { name, arguments: args }), invoke, base);
  for (const field of [{ organization_id: id }, { importe: 1 }, { user_id: id }, { accion: "aprobar" }, { rol: "admin" }]) {
    assertEquals((await (await call({ ...valid, ...field })).json()).error.code, -32602);
  }
  const output = await (await call(valid)).json();
  assertEquals(output.result.structuredContent.revision, base + "/tesoreria/conciliacion?cuenta=" + cuenta + "&mes=2026-10&mcp=" + id);
  assert(!JSON.stringify(output).includes(token));
  const summary = await (await call({ cuenta, inicio: "2026-09-01", fin: "2026-10-31" }, "lc_consultar_banco")).json();
  assert(summary.result.structuredContent.meses[0].origen.includes("mes=2026-09"));
  assert(summary.result.structuredContent.meses[1].origen.includes("mes=2026-10"));
  assert(!(await (await call({ id }, "lc_estado")).text()).includes("mensaje privado"));
  assertEquals(actions, ["preparar", "conectado", "consultar", "conectado", "estado"]);
});
