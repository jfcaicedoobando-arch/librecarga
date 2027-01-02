import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { ErrorAgrupado, leerSolicitud } from "../_shared/repAgrupado/contrato.ts";
import { base, cuenta, id, request } from "./handler.fixture.ts";
import { mcp, type Invoke } from "./handler.ts";
import { listTools, toolCall } from "./tools.ts";
import type { CanalRep } from "./repAcciones.ts";
import original from "./catalogo.fixture.json" with { type: "json" };

const ver = "lc_previsualizar_rep_agrupado", timbrar = "lc_timbrar_rep_agrupado", consultar = "lc_consultar_rep_agrupado";
const movimiento = "33333333-3333-4333-8333-333333333333";
const nota = "44444444-4444-4444-8444-444444444444";
const rep = "55555555-5555-4555-8555-555555555555";
const identidad = { org: "00000000-0000-0000-0000-000000000001", actor: crypto.randomUUID(), acceso: crypto.randomUUID() };
const revision = "a".repeat(64), autorizacion = "TIMBRAR REP AGRUPADO";
const confirmar = { revision, autorizacion, sinPrevios: true };
const documentos = [id, cuenta, nota];
const xmls = documentos.map(uuid => '<cfdi:Comprobante UUID="' + uuid + '">' + "confidencial".repeat(600) + "</cfdi:Comprobante>");
const fecha = "2026-10-15";
const abono = { movimiento, fecha, importe: 232 };
const factura = { fecha: "2026-10-01", aplicado: 116, base: 100, iva: 16, saldo: 0 };
const resumen = {
  ...abono, moneda: "MXN", cliente: cuenta, emisor: "AAA010101AAA", receptor: "BBB010101BBB",
  facturas: [
    { ...factura, uuid: id, folio: "101", original: 116, credito: 0, xml: xmls[0] },
    { ...factura, uuid: cuenta, folio: "102", original: 174, credito: 58 },
  ],
  notas: [{ uuid: nota, factura: cuenta, fecha: "2026-10-07", importe: 58, ruta: "confidencial" }],
  identidad,
};
const vista = { ...abono, estado: "previsualizado", resumen, revision, xmls, proveedor: "confidencial" };
const aplicado = { ...vista, estado: "aplicado", rep, folio: "P201", verificado: "2026-10-15T12:00:00Z" };
type Datos = Record<string, unknown>;

function escenario({ oauth = false, write = true, scope = true, limite = false } = {}) {
  const pasos: Datos[] = [], huellas: string[] = [], llamadas: string[] = [];
  const prueba = { habilitado: true, actor: { ...identidad } as Datos, salida: vista as unknown, error: null as Error | null };
  const canal: CanalRep = {
    contexto: () => Promise.resolve({ habilitado: !prueba.habilitado }),
    ejecutar: () => Promise.reject(new Error("No corresponde una sustitución")),
    agrupado: {
      contexto: digest => {
        huellas.push(digest);
        return Promise.resolve(prueba.habilitado ? { ...prueba.actor, interno: "confidencial" } : null);
      },
      ejecutar: (actor, datos) => {
        pasos.push({ actor, datos: leerSolicitud(datos) });
        return prueba.error ? Promise.reject(prueba.error) : Promise.resolve(prueba.salida);
      },
    },
  };
  const invoke: Invoke = (_hash, accion, datos) => {
    llamadas.push(accion + JSON.stringify(datos));
    if (accion === "contexto") return Promise.resolve({ data: { preparar: write } });
    if (accion === "consultar" && limite) return Promise.resolve({ data: { error: "MCP_LIMITE", retry_after: 19 } });
    return Promise.resolve({ data: { cuentas: [] } });
  };
  const llamar = async (name?: string, args?: object, headers = {}) => {
    const req = name ? request("tools/call", { name, arguments: args }, headers) : request("tools/list");
    const respuesta = await mcp(req, invoke, base,
      oauth ? { profileId: identidad.acceso, write, rep: scope, challenge: "Bearer", tools: t => t } : undefined, { canal });
    if (respuesta.status === 413) return { code: 413 };
    const body = await respuesta.json();
    const salida = JSON.stringify([llamadas, body]);
    for (const dato of ["confidencial", "cfdi:Comprobante", ...Object.values(identidad)]) assert(!salida.includes(dato));
    return body.error ?? body.result.structuredContent ?? body.result.tools.map((t: Datos) => t.name);
  };
  return { llamar, pasos, huellas, prueba, llamadas, canal, invoke };
}

Deno.test("REP agrupado · sólo el permiso fiscal habilita el catálogo y cada operación", async () => {
  const aislado = escenario();
  assertEquals((await aislado.llamar()).sort(), [...original.lectura, ...original.preparacion, ...original.agrupado].sort());
  aislado.prueba.habilitado = false;
  assertEquals((await aislado.llamar()).sort(), [...original.lectura, ...original.preparacion, ...original.rep].sort());
  for (const name of [ver, timbrar, consultar]) {
    for (const [write, fiscal, propio] of [[false, false, true], [false, true, true], [true, false, false], [true, true, false]]) {
      assert(!listTools(write, fiscal, propio).some(t => t.name === name));
    }
    const descriptor = listTools(true, false, true).find(t => t.name === name);
    assertEquals(descriptor?.annotations, {
      readOnlyHint: name === ver, destructiveHint: name === timbrar, idempotentHint: true, openWorldHint: true,
    });
    const args = name === consultar ? { movimiento } : { movimiento, documentos, ...(name === timbrar && confirmar) };
    for (const opciones of [{ write: false }, { oauth: true, scope: false }]) {
      const c = escenario(opciones);
      assertEquals((await c.llamar(name, args)).code, -32602);
      assertEquals(c.pasos, []);
    }
    const c = escenario();
    c.prueba.habilitado = false;
    assertEquals((await c.llamar(name, args)).error, "MCP_AGRUPADO_PERMISO");
    c.prueba.habilitado = true;
    c.prueba.actor.acceso = null;
    assertEquals((await c.llamar(name, args)).error, "MCP_AGRUPADO_PERMISO");
    assertEquals(c.pasos, []);
  }
});

Deno.test("REP agrupado · protocolo moderno verifica el nombre y revalida la conexión al timbrar", async () => {
  const c = escenario();
  const version = "2026-07-28";
  const _meta = {
    "io.modelcontextprotocol/protocolVersion": version,
    "io.modelcontextprotocol/clientInfo": { name: "qa", version: "1" },
    "io.modelcontextprotocol/clientCapabilities": {},
  };
  const llamar = (name: string, cabecera = name) => {
    const args = { movimiento, xmls, ...(name === timbrar && confirmar) };
    const req = request("tools/call", { _meta, name, arguments: args }, {
      "MCP-Protocol-Version": version, "Mcp-Method": "tools/call", "Mcp-Name": cabecera,
    });
    return mcp(req, c.invoke, base, undefined, { canal: c.canal });
  };
  assertEquals((await llamar(timbrar, ver)).status, 400);
  assertEquals(c.pasos, []);
  const prev = await llamar(ver);
  assertEquals(prev.headers.get("Cache-Control"), "no-store");
  const { result } = await prev.json();
  assertEquals(result.resultType, "complete");
  assertEquals(result.structuredContent.revision, revision);
  assert(!JSON.stringify(result).includes("confidencial"));
  c.prueba.habilitado = false;
  assertEquals((await llamar(timbrar)).status, 413);
  assertEquals((await c.llamar(timbrar, { movimiento, documentos, ...confirmar })).error, "MCP_AGRUPADO_PERMISO");
  assertEquals(c.pasos.length, 1);
});

Deno.test("REP agrupado · exige fuente única y confirmación específica sin aceptar actor, perfil o importe", () => {
  for (const args of [{}, { documentos: [id] }, { documentos: [id, id] }, { documentos, xmls },
    { xmls: ["corto", "corto"] }, { documentos: Array.from({ length: 13 }, () => crypto.randomUUID()) },
    { xmls: [xmls[0], "é".repeat(131073)] }, { xmls: Array.from({ length: 5 }, (_, i) => i + "a".repeat(220000)) }]) {
    assertEquals(toolCall(ver, { movimiento, ...args }, true, false, true), null);
  }
  const datos = { movimiento, documentos, ...confirmar };
  for (const extra of [{ actor: id }, { org: id }, { perfil: cuenta }, { acceso: id }, { paso: "consultar" },
    { importe: 232 }, { resumen }, { revision: "x" }, { sinPrevios: false }, { autorizacion: "TIMBRAR SUSTITUTO" }]) {
    assertEquals(toolCall(timbrar, { ...datos, ...extra }, true, false, true), null);
  }
  assertEquals(toolCall(timbrar, { movimiento, documentos, revision, autorizacion }, true, false, true), null);
  assertEquals(toolCall(ver, datos, true, false, true), null);
  assertEquals(toolCall(consultar, datos, true, false, true), null);
  assertEquals(toolCall(consultar, { movimiento, xmls }, true, false, true), null);
});

Deno.test("REP agrupado · exige la misma hora del CEP en la vista y conserva los segundos al timbrar", async () => {
  const c = escenario();
  const args = { movimiento, documentos, horaPago: "09:42:13" };
  assert(!("horaPago" in await c.llamar(ver, { movimiento, documentos })));
  assertEquals((await c.llamar(ver, args)).error, "MCP_AGRUPADO_DATOS");
  c.prueba.salida = { ...vista, horaPago: "09:42:12" };
  assertEquals((await c.llamar(ver, args)).error, "MCP_AGRUPADO_DATOS");
  assertEquals((await c.llamar(ver, { movimiento, documentos })).error, "MCP_AGRUPADO_DATOS");
  c.prueba.salida = { ...vista, horaPago: args.horaPago };
  assertEquals((await c.llamar(ver, args)).horaPago, args.horaPago);
  c.prueba.salida = aplicado;
  assertEquals((await c.llamar(timbrar, { ...args, ...confirmar })).rep, rep);
  assertEquals(c.pasos.slice(-2), [
    { actor: identidad, datos: { ...args, paso: "previsualizar" } },
    { actor: identidad, datos: { ...args, ...confirmar, paso: "timbrar" } },
  ]);
});

Deno.test("REP agrupado · sólo acepta HH:mm:ss local y la consulta sólo usa el movimiento", () => {
  for (const horaPago of ["", "9:42:13", "09:42", "24:00:00", "09:60:00", "09:42:60", "09:42:13.1", "09:42:13Z", "09:42:13-06:00", null]) {
    assertEquals(toolCall(ver, { movimiento, xmls, horaPago }, true, false, true), null);
    assertEquals(toolCall(timbrar, { movimiento, xmls, horaPago, ...confirmar }, true, false, true), null);
  }
  assertEquals(toolCall(consultar, { movimiento, horaPago: "09:42:13" }, true, false, true), null);
});

for (const oauth of [false, true]) {
  Deno.test("REP agrupado · revisión, emisión y recuperación por el mismo movimiento · OAuth " + oauth, async () => {
    for (const origen of [{ documentos }, { xmls }]) {
      const c = escenario({ oauth });
      const args = { movimiento, ...origen };
      const prev = await c.llamar(ver, args);
      assertEquals(prev.revision, revision);
      assertEquals(prev.resumen.facturas.map((f: Datos) => f.aplicado), [116, 116]);
      assertEquals(prev.resumen.notas[0].factura, cuenta);
      c.prueba.salida = { ...vista, estado: "reservado" };
      assertEquals((await c.llamar(timbrar, { ...args, ...confirmar })).estado, "reservado");
      c.prueba.salida = { ...vista, estado: "emitido" };
      assertEquals((await c.llamar(consultar, { movimiento })).estado, "emitido");
      c.prueba.salida = aplicado;
      assertEquals((await c.llamar(consultar, { movimiento })).rep, rep);
      assertEquals(c.pasos, [
        { actor: identidad, datos: { ...args, paso: "previsualizar" } },
        { actor: identidad, datos: { ...args, ...confirmar, paso: "timbrar" } },
        { actor: identidad, datos: { movimiento, paso: "consultar" } },
        { actor: identidad, datos: { movimiento, paso: "consultar" } },
      ]);
      assertEquals(c.llamadas.filter(l => l === "consultar{}").length, 4);
      assertEquals(c.huellas.length, "xmls" in origen ? 6 : 4);
      assert(c.huellas.every(h => oauth ? h === "" : /^[a-f0-9]{64}$/.test(h)));
    }
  });
}

Deno.test("REP agrupado · sólo se amplía el cuerpo para XML con permiso. Se mantiene la cuota", async () => {
  const c = escenario();
  assertEquals((await c.llamar(consultar, { movimiento, xmls })).code, 413);
  assertEquals((await c.llamar("lc_cuentas", { xmls })).code, 413);
  assertEquals((await c.llamar(ver, { movimiento, xmls }, { "Content-Length": "3000000" })).code, 413);
  assertEquals((await c.llamar(ver, { movimiento, xmls: ["x".repeat(2_200_000)] })).code, 413);
  assertEquals((await c.llamar(ver, { movimiento, xmls, otros: "x".repeat(16385) })).code, 413);
  c.prueba.habilitado = false;
  assertEquals((await c.llamar(ver, { movimiento, xmls })).code, 413);
  assertEquals(c.pasos, []);
  const limitado = escenario({ limite: true });
  assertEquals(await limitado.llamar(ver, { movimiento, xmls }), {
    error: "MCP_LIMITE", retryable: true, nextAction: "wait", retry_after: 19,
  });
  assertEquals(limitado.pasos, []);
});

Deno.test("REP agrupado · un resultado incierto lleva al seguimiento sin divulgar documentos ni volver a emitir", async () => {
  const c = escenario();
  c.prueba.error = new Error(xmls[0]);
  const fallo = await c.llamar(timbrar, { movimiento, xmls, ...confirmar });
  assertEquals([fallo.error, fallo.retryable, fallo.nextAction], ["MCP_AGRUPADO_PENDIENTE", false, consultar]);
  for (const codigo of ["REVISION", "PROVEEDOR", "CLIENTE"] as const) {
    c.prueba.error = new ErrorAgrupado(codigo);
    assertEquals((await c.llamar(ver, { movimiento, documentos })).error, "MCP_AGRUPADO_" + codigo);
  }
  c.prueba.error = null;
  for (const dano of [{ movimiento: cuenta }, { resumen: { ...resumen, importe: 12 } }, { rep: null },
    { folio: null }, { folio: xmls[0] }, { folio: "confidencial" }, { verificado: "confidencial" },
    { estado: "previsualizado" }]) {
    c.prueba.salida = { ...aplicado, ...dano };
    assertEquals((await c.llamar(consultar, { movimiento })).error, "MCP_AGRUPADO_PENDIENTE");
  }
  assertEquals(c.pasos.filter(p => (p.datos as Datos).paso === "timbrar").length, 1);
});
