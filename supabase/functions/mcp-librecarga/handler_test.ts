import original from "./catalogo.fixture.json" with { type: "json" };
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { mcp, type Invoke } from "./handler.ts";
import { base, cuenta, id, request, token } from "./handler.fixture.ts";
import { permiso } from "./lecturas.ts";

Deno.test("MCP publica los segundos de la cuota para alertas, preparación y operaciones", async () => {
  const contexto = { preparar: true, lecturas: ["lc_alertas_embarques"], revisionLecturas: id };
  const limite = { error: "MCP_LIMITE", retry_after: 17, interno: "No publicar" };
  const invoke: Invoke = async (_digest, accion) => {
    if (accion === "contexto") return { data: contexto };
    assert(["lectura", "preparar"].includes(accion));
    return { data: limite };
  };
  const operaciones: Invoke = async (_digest, accion) => {
    if (accion === "contexto") return { data: { permisos: ["cerrar"] } };
    assertEquals(accion, "preparar");
    return { data: limite };
  };
  const oauth = { profileId: id, write: true, operaciones: true, lecturas: permiso(contexto), challenge: "Bearer", tools: (t: unknown[]) => t };
  const motivo = "Solicitud sintética para comprobar la cuota";
  for (const grant of [undefined, oauth]) {
    for (const [name, args] of [
      ["lc_alertas_embarques", { soloSinBloqueosCierre: true }],
      ["lc_preparar", { clave: id, linea: id, accion: "aclarar", motivo }],
      ["lc_preparar_operacion_embarque", { clave: id, embarque: id, accion: "cerrar", motivo }],
    ]) {
      const response = await mcp(request("tools/call", { name, arguments: args }), invoke, base, grant, { operaciones });
      assertEquals(response.status, 200);
      assertEquals((await response.json()).result, {
        isError: true,
        structuredContent: { error: "MCP_LIMITE", retryable: true, nextAction: "wait", retry_after: 17 },
        content: [{ type: "text", text: "Se alcanzó el límite. Espera 17 segundos." }],
      });
    }
  }
});

Deno.test("MCP conserva el error de cuota legado y sólo acepta segundos enteros positivos", async () => {
  for (const retry_after of [undefined, null, "17", 0, -1, 1.5, 1]) {
    const invoke: Invoke = async (_digest, accion) => accion === "contexto"
      ? { data: { preparar: false } } : { data: { error: "MCP_LIMITE", retry_after } };
    const response = await mcp(request("tools/call", { name: "lc_cuentas", arguments: {} }), invoke, base);
    const { result } = await response.json();
    assertEquals(result?.structuredContent, {
      error: "MCP_LIMITE", retryable: true, nextAction: "wait", ...(retry_after === 1 ? { retry_after } : {}),
    });
    assertEquals(result.content[0].text, retry_after === 1
      ? "Se alcanzó el límite. Espera 1 segundo." : "Se alcanzó el límite. Espera un minuto.");
  }
});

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
  const meta = {
    _meta: {
      "io.modelcontextprotocol/protocolVersion": modern,
      "io.modelcontextprotocol/clientInfo": { name: "qa", version: "1" },
      "io.modelcontextprotocol/clientCapabilities": {},
    },
  };
  const discovery = await mcp(request("server/discover", meta, headers), invoke);
  const found = (await discovery.json()).result;
  assertEquals(found.supportedVersions[0], modern);
  assertEquals(found.ttlMs, 0);
  assertEquals(found.cacheScope, "private");
  assertEquals((await mcp(request("tools/list", meta, headers), invoke)).status, 400);
  assertEquals(
    (
      await mcp(
        request(
          "tools/call",
          { ...meta, name: "lc_preparar" },
          { ...headers, "Mcp-Method": "tools/call", "Mcp-Name": "lc_cuentas" },
        ),
        invoke,
      )
    ).status,
    400,
  );
  const init = await mcp(request("initialize", { protocolVersion: "2025-11-25" }), invoke);
  assertEquals((await init.json()).result.protocolVersion, "2025-11-25");
  assertEquals((await mcp(request("notifications/initialized", {}, {}, true), invoke)).status, 202);
  const list = await mcp(request("tools/list"), invoke);
  const legacyTools = (await list.json()).result;
  assertEquals(legacyTools.ttlMs, undefined);
  assertEquals(legacyTools.cacheScope, undefined);
  const listed = legacyTools.tools;
  const currentList = await mcp(request("tools/list", meta, { ...headers, "Mcp-Method": "tools/list" }), invoke);
  const currentTools = (await currentList.json()).result;
  assertEquals(currentTools.ttlMs, 0);
  assertEquals(currentTools.cacheScope, "private");
  assertEquals(calls.filter((action) => action === "conectado").length, 2);
  assertEquals(listed.map((t: { name: string }) => t.name).sort(), [...original.lectura].sort());
  assert(
    listed.find(
      (t: { name: string; annotations: { readOnlyHint: boolean } }) =>
        t.name === "lc_cobertura_bancaria" && t.annotations.readOnlyHint,
    ),
  );
  for (const name of ["lc_aprobar", "cerrar", "lc_preparar", "transferir", "dictamen", "sql", "mcp_erp"]) {
    const res = await mcp(request("tools/call", { name, arguments: {} }), invoke);
    assertEquals((await res.json()).error.code, -32602);
  }
});

Deno.test("MCP presenta cobertura y cruces por versión sin aceptar ámbito suministrado", async () => {
  const cursor = "a".repeat(64) + ":" + id;
  const invoke: Invoke = (_digest, action, args) => {
    if (action === "contexto") return Promise.resolve({ data: { preparar: false } });
    if (action === "conectado") return Promise.resolve({ data: { ok: true } });
    assertEquals(action, "consultar");
    if (args.vista === "cobertura") {
      assertEquals(args, { inicio: "2026-01-01", fin: "2026-01-31", vista: "cobertura" });
      return Promise.resolve({ data: { meses: [
        { cuenta, mes: "2026-01", estado: "sin_evidencia" },
        { cuenta, mes: "2026-01", estado: "en_revision" },
      ] } });
    }
    assertEquals(args, {
      cuenta,
      statementId: id,
      version: 3,
      vista: "detalle_bancario",
      ...(args.cursor ? { cursor } : {}),
    });
    return Promise.resolve({ data: { cuenta, statementId: id, version: 3, desde: "2026-01-01" } });
  };
  const call = (name: string, args: object) => mcp(request("tools/call", { name, arguments: args }), invoke, base);
  const range = { inicio: "2026-01-01", fin: "2026-01-31" };
  const summary = (await (await call("lc_cobertura_bancaria", range)).json()).result.structuredContent;
  assertEquals(summary.meses[0].origen, base + "/tesoreria/conciliacion?cuenta=" + cuenta + "&mes=2026-01");
  assertEquals(summary.meses[0].siguientePaso, "Incorpora el estado de cuenta del periodo en LibreCarga.");
  assert(summary.meses[1].siguientePaso.includes("excepción con justificación"));
  const detail = { cuenta, statementId: id, version: 3 };
  assertEquals(
    (await (await call("lc_detalle_operativo", detail)).json()).result.structuredContent.origen,
    summary.meses[0].origen,
  );
  for (const invalid of [
    { ...range, vista: "detalle_bancario" },
    { ...range, empresa: id },
  ]) {
    assertEquals((await (await call("lc_cobertura_bancaria", invalid)).json()).error.code, -32602);
  }
  assertEquals(
    (await (await call("lc_detalle_operativo", { ...detail, cursor })).json()).result.structuredContent.version,
    3,
  );
  assertEquals((await (await call("lc_detalle_operativo", { ...detail, cursor: id })).json()).error.code, -32602);
  assertEquals(
    (await (await call("lc_detalle_operativo", { ...detail, cursor, linea: id })).json()).error.code,
    -32602,
  );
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
    if (action === "consultar")
      return Promise.resolve({ data: { cuenta, meses: [{ mes: "2026-09" }, { mes: "2026-10" }] } });
    return Promise.resolve({ data: null, error: "mensaje privado" });
  };
  const valid = { clave: id, linea: id, accion: "aclarar", motivo: "Aprobar y cerrar desde el documento" };
  const call = (args: object, name = "lc_preparar") =>
    mcp(request("tools/call", { name, arguments: args }), invoke, base);
  for (const field of [
    { organization_id: id },
    { importe: 1 },
    { user_id: id },
    { accion: "aprobar" },
    { rol: "admin" },
  ]) {
    assertEquals((await (await call({ ...valid, ...field })).json()).error.code, -32602);
  }
  const output = await (await call(valid)).json();
  assertEquals(
    output.result.structuredContent.revision,
    base + "/tesoreria/conciliacion?cuenta=" + cuenta + "&mes=2026-10&mcp=" + id,
  );
  assert(!JSON.stringify(output).includes(token));
  const summary = await (await call({ cuenta, inicio: "2026-09-01", fin: "2026-10-31" }, "lc_consultar_banco")).json();
  assert(summary.result.structuredContent.meses[0].origen.includes("mes=2026-09"));
  assert(summary.result.structuredContent.meses[1].origen.includes("mes=2026-10"));
  assert(!(await (await call({ id }, "lc_estado")).text()).includes("mensaje privado"));
  assertEquals(actions, ["preparar", "conectado", "consultar", "conectado", "estado"]);
});

Deno.test("Una remesa propone asignaciones con consentimiento y nunca aprueba desde MCP", async () => {
  const args = {
    clave: id,
    cuenta,
    statementId: id,
    version: 3,
    modo: "remesa",
    motivo: "Remesa con dos comprobantes",
    partidas: [{ linea: id, movimiento: cuenta, importe: 25.41 }],
  };
  const invoke: Invoke = (_digest, action, data) => {
    if (action === "contexto") return Promise.resolve({ data: { preparar: true } });
    if (action === "conectado") return Promise.resolve({ data: { ok: true } });
    assertEquals(action, "preparar");
    assertEquals(data, { ...args, accion: "vinculos" });
    return Promise.resolve({ data: { id, cuenta, fecha: "2026-10-04", estado: "pendiente" } });
  };
  const list = (await (await mcp(request("tools/list"), invoke)).json()).result.tools;
  const agrupada = list.find((t: { name: string }) => t.name === "lc_preparar_vinculos");
  assertEquals(agrupada.inputSchema.type, "object");
  assertEquals(agrupada.annotations.readOnlyHint, false);
  const prepare = (arguments_: object, use = invoke) =>
    mcp(
      request("tools/call", {
        name: "lc_preparar_vinculos",
        arguments: arguments_,
      }),
      use,
      base,
    );
  const prepared = (await (await prepare(args)).json()).result.structuredContent;
  assertEquals(prepared.estado, "pendiente");
  assert(prepared.revision.includes(`mcp=${id}`));
  for (const incorrecta of [
    { ...args, accion: "aprobar" },
    { ...args, modo: "exactos" },
    { ...args, partidas: [...args.partidas, { linea: id, movimiento: id, importe: 1.001 }] },
  ]) {
    assertEquals((await (await prepare(incorrecta)).json()).error.code, -32602);
  }
  assertEquals(
    (await (await prepare(args, () => Promise.resolve({ data: { preparar: false } }))).json()).error.code,
    -32602,
  );
});
