import assert from "node:assert/strict";
import { call } from "../local-fixtures.mjs";
import { A } from "./fixtures.mjs";

export const baseline = [
  "lp_expediente_poliza",
  "lp_estado_recepcion",
  "lp_consultar_estados",
  "lp_recepcion_bancaria",
  "lp_conciliacion_libro",
  "lp_control_periodo",
  "lp_consultar_cuentas",
  "lp_consultar_solicitud",
  "lp_candidatos_reconstruccion",
];
export const added = [
  "consultar_polizas",
  "consultar_cfdi",
  "consultar_balanza",
  "consultar_auxiliar",
  "estados_financieros",
  "auditar_periodo",
  "consultar_hallazgos",
].map((s) => "lp_" + s);
export const period = { year: 2026, fromPeriod: 11, toPeriod: 11, book: "traditional" };
export async function keyFor(actor, scope = "read", company = A) {
  const res = await call("lp", "/rest/v1/rpc/erp27_mcp_connections", {
    method: "POST",
    token: actor.access_token,
    body: { p_action: "issue", p_company: company, p_id: null, p_scope: scope, p_name: "QA contabilidad" },
  });
  assert.equal(res.status, 200, res.data?.message);
  assert.match(res.data.secret, /^lp_mcp_[a-f0-9]{64}$/);
  return res.data;
}
export async function connect(port, token, record = () => {}) {
  assert.ok(Number.isInteger(port) && port >= 1024 && port < 65536);
  let sequence = 0;
  async function send(method, params, drop = false) {
    const res = await fetch(
      "http://127.0.0.1:" + port + (/^(lp|lc)_mcp_/.test(token) ? "/mcp" : "/oauth/mcp"),
      {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(45000),
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + token,
          Accept: "application/json, text/event-stream",
          "MCP-Protocol-Version": "2025-11-25",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          method,
          params,
          ...(method === "notifications/initialized" ? {} : { id: ++sequence }),
        }),
      },
    );
    if (res.status === 202) return;
    if (drop) {
      assert.equal(res.status, 200);
      await res.body.cancel();
      return;
    }
    if (res.status === 401 || res.status === 403) return { status: res.status, isError: true };
    assert.equal(res.status, 200, method);
    const { result, error } = await res.json();
    if (error) return { error, isError: true };
    return result;
  }
  const handshake = await send("initialize", {
    protocolVersion: "2025-11-25",
    capabilities: {},
    clientInfo: { name: "qa-contabilidad", version: "1.0" },
  });
  assert.equal(handshake.protocolVersion, "2025-11-25");
  await send("notifications/initialized", {});
  const { tools } = await send("tools/list", {});
  assert.ok(tools);
  async function raw(name, args = {}, drop = false) {
    const start = performance.now();
    const res = await send("tools/call", { name, arguments: args }, drop);
    record({
      name,
      args,
      response: res?.structuredContent,
      status: drop ? "interrumpida" : res.isError ? "denegada" : "ok",
      ms: Math.round(performance.now() - start),
    });
    return res;
  }
  async function read(name, args) {
    const r = await raw(name, args);
    assert.ok(
      !r.isError && r.structuredContent,
      name + " " + JSON.stringify(r.error || r.status || r.content?.[0]?.text)?.slice(0, 230),
    );
    return r.structuredContent;
  }
  return { read, raw, tools, send };
}
