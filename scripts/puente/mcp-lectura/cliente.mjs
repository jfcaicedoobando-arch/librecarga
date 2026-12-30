import assert from "node:assert/strict";
import { setTimeout as pausa } from "node:timers/promises";
import { altaOAuth, erp } from "./servidor.mjs";

export const versionAnterior = "2025-11-25";
export const versionActual = "2026-07-28";
const info = { name: "qa-lecturas", version: "1.0.0" };

export function limitar() {
  const registros = new Map();
  return async (persona, costo = 1) => {
    const inicio = Date.now();
    const usos = registros.get(persona) ?? [];
    registros.set(persona, usos);
    while (true) {
      while (usos.length && usos[0] + 61000 <= Date.now()) usos.shift();
      if (usos.length + costo <= 60) break;
      await pausa(Math.max(5, usos[0] + 61000 - Date.now()));
    }
    for (let i=0; i<costo; i++) usos.push(Date.now());
    return Date.now() - inicio;
  };
}

export async function conexion(ctx, usuario, modo = "modular", protocolo = versionAnterior) {
  const oauth = modo === "oauth";
  const alta = oauth ? await altaOAuth(usuario) : modo === "modular" ?
    await erp(usuario, "crear_lector", {}) :
    await erp(usuario, "crear", { preparar: modo === "preparacion", nombre: "Lectura de laboratorio" });
  if (!oauth) assert.match(alta.token, /^lc_mcp_[a-f0-9]{64}$/);
  const url = () => ctx.lc + (oauth ? "/functions/v1/mcp-librecarga/oauth/mcp" : "/mcp");
  const revocar = async () => {
    const r = await erp(usuario, "revocar", { id: alta.id });
    assert(r.ok);
  };
  ctx.terminar.push(revocar);
  let revision = null;
  function conVersion(version) {
    const cliente = transporte(ctx, { url:url(), token: alta.token, usuario, modo, version });
    return {
      ...cliente, id: alta.id, usuario, modo, version, revocar, conVersion,
      habilitar: async (lista, administrador = ctx.admin, esperado = 200) => {
        const r = await erp(administrador, "configurar_lecturas", { id: alta.id, lecturas: lista, revision }, esperado);
        if (esperado === 200) { assert.deepEqual(r.lecturas, [...lista].sort()); revision = r.revisionLecturas; }
        return r;
      },
    };
  }
  const c = conVersion(protocolo);
  await c.iniciar();
  return c;
}

export function transporte(ctx, { url, token, usuario, modo, version }) {
  const actual = version === versionActual;
  const origen = new URL(url);
  assert.equal(origen.hostname, "127.0.0.1");
  assert.equal(origen.protocol, "http:");
  assert([ctx.lc,ctx.lp].includes(origen.origin));
  let secuencia = 0;
  async function enviar(method, params = {}, opciones = {}) {
    const espera = method === "tools/call" ? await ctx.limitar(usuario.sesion.user.id, opciones.costo) : 0;
    const antes = await ctx.verificar.foto();
    const cabeceras = { "Content-Type": "application/json", Authorization: "Bearer " + token,
      Accept: "application/json, text/event-stream","MCP-Protocol-Version": version };
    if (actual) {
      params = { ...params, _meta: {
        "io.modelcontextprotocol/protocolVersion": version,
        "io.modelcontextprotocol/clientInfo": info,
        "io.modelcontextprotocol/clientCapabilities": {},
      } };
      cabeceras["Mcp-Method"] = method;
      if (params.name) cabeceras["Mcp-Name"] = params.name;
    }
    const solicitud = { jsonrpc: "2.0", method, params, ...(method.startsWith("notifications/") ? {} : { id: ++secuencia }) };
    const inicio = performance.now();
    const req = fetch(url, {
      method: "POST", redirect: "error", headers: cabeceras, body: JSON.stringify(solicitud),
      signal: AbortSignal.timeout(45000),
    });
    opciones.alEnviar?.();
    const http = await req;
    const data = http.status === 200 ? await http.json() : { bytes: (await http.arrayBuffer()).byteLength };
    const ms = Math.ceil(performance.now() - inicio);
    const tecnica = await ctx.verificar.sinCambios(antes);
    ctx.informe.llamadas.push({ caso: ctx.caso, empresa: usuario.empresa, rol: usuario.rol, modo, version,
      metodo: params.name ?? method, http: http.status, codigo: data.error?.code ?? data.result?.structuredContent?.error,
      espera, ms, tecnica });
    assert.equal(http.status, opciones.http ?? (method.startsWith("notifications/") ? 202 : 200),
      method + " " + (params.name ?? "") + " HTTP " + http.status);
    if (http.status !== 200) {
      assert.equal(data.bytes, 0);
      return;
    }
    assert.equal(data.jsonrpc, "2.0");
    assert.equal(data.id, solicitud.id);
    if (opciones.rpc) {
      assert.equal(data.error?.code, opciones.rpc);
      assert.equal(data.result, undefined);
      return data.error;
    }
    assert(!data.error, JSON.stringify(data.error));
    if (actual) {
      assert.equal(data.result.resultType, "complete");
      if (["tools/list", "server/discover"].includes(method)) {
        assert.equal(data.result.ttlMs, 0);
        assert.equal(data.result.cacheScope, "private");
      }
    }
    return data.result;
  }
  return {
    enviar,
    async iniciar() {
      if (actual) {
        const r = await enviar("server/discover");
        assert(r.supportedVersions.includes(version));
      } else {
        const r = await enviar("initialize", { protocolVersion: version, capabilities: {}, clientInfo: info });
        assert.equal(r.protocolVersion, version);
        await enviar("notifications/initialized");
      }
    },
    async listar() {
      const { tools } = await enviar("tools/list");
      assert.equal(new Set(tools.map(t => t.name)).size, tools.length);
      return tools;
    },
    async leer(name, args = {}, opciones = {}) {
      const r = await enviar("tools/call", { name, arguments: args }, opciones);
      if (opciones.http || opciones.rpc) return r;
      if (opciones.error) {
        assert.equal(r.isError, true);
        assert.equal(r.structuredContent.error, opciones.error);
        return r.structuredContent;
      }
      assert(!r.isError, name + " " + (r.structuredContent?.error ?? ""));
      assert.equal(typeof r.structuredContent, "object");
      assert.deepEqual(JSON.parse(r.content[0].text), r.structuredContent);
      return r.structuredContent;
    },
  };
}

// Un cliente descarta tanto el resultado viejo como el error viejo al cambiar de empresa.
export function seleccion(inicial) {
  let generacion = 0, cliente = inicial;
  return {
    cambiar(siguiente) { generacion++; cliente = siguiente; },
    async leer(nombre, filtros, opciones) {
      const solicitud = generacion;
      const valor = await cliente.leer(nombre, filtros, opciones);
      return solicitud === generacion ? valor : { descartado: true };
    },
  };
}
