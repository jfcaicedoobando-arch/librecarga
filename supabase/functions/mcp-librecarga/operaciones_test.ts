import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { type Invoke, mcp } from "./handler.ts";
import { base, cuenta, id, request } from "./handler.fixture.ts";

const revision = "a".repeat(64), familia = "operativa";
const inicio = "2026-10-20T15:00:00Z", vence = "2026-10-20T15:30:00Z";
const perfil = { preparar: true, lecturas: ["lc_mis_solicitudes"], revisionLecturas: id };
const vista = {
  id, revision, familia, estado: "pendiente", accion: "cerrar", embarque: cuenta, expediente: "PRUEBA1",
  creada: inicio, vence, bloqueos: [], observaciones: ["revisar_reapertura"], sinComprobar: [], elegible: true,
  contenedores: [{ id, faltaDescarga: true, faltaDevolucion: false, nombre: "secreto" }],
  saldos: { cxp_pagada: [{ moneda: "USD", saldo: 0, nota: "secreto" }] }, sello: "secreto", motivo: "secreto",
};
const preparar = "lc_preparar_operacion_embarque", cerrar = "lc_cerrar_embarque";
const propuesta = { clave: id, motivo: "Verificación de la entrega con el proveedor", embarque: cuenta, accion: "cerrar" };
const confirma = { id, revision, autorizacion: "CERRAR EMBARQUE" };

function cliente(oauth: boolean, scope = true, escribir = true, modular = false) {
  const pasos: string[] = [];
  const actuales = { ...perfil, preparar: escribir, modular };
  const conexion: Invoke = () => Promise.resolve({ data: actuales });
  const canal: Invoke = (hash, paso, datos) => {
    assertEquals(oauth ? hash === "" : hash.length === 64, true);
    pasos.push(paso);
    if (paso === "contexto") return Promise.resolve({ data: { permisos: ["cerrar"] } });
    if (paso === "listado") return Promise.resolve({ data: {
      corte: "2026-10-20", zonaHoraria: "America/Mexico_City", siguienteCursor: null, total: 1,
      filas: [{ ...vista, porVencer: true }],
    } });
    if (paso === "cerrar" && datos.revision !== revision) return Promise.resolve({ data: null, error: "MCP_VERSION" });
    if (paso === "preparar") return Promise.resolve({ data: vista });
    return Promise.resolve({ data: { ...vista, estado: "registrada", elegible: false,
      acuse: { id, canal: "mcp", estadoEmbarque: "Cerrado", notas: "secreto" } } });
  };
  async function pedir(name?: string, args: object = {}) {
    const req = request(name ? "tools/call" : "tools/list", name ? { name, arguments: args } : {});
    const r = await mcp(req, conexion, base, oauth ? {
      write: escribir, profileId: id, challenge: "Bearer", operaciones: scope, tools: t => t,
      lecturas: { modular, nombres: actuales.lecturas, revision: id },
    } : undefined, { operaciones: canal });
    const body = await r.json();
    assert(!JSON.stringify(body).includes("secreto"));
    return body;
  }
  return { pedir, pasos };
}

for (const oauth of [false, true]) Deno.test("Decisión de cierre aislada de compras y de REP, OAuth=" + oauth, async () => {
  const { pedir, pasos } = cliente(oauth);
  const herramientas = (await pedir()).result.tools;
  const nombres = herramientas.map((x: {name: string}) => x.name);
  assert(nombres.includes(preparar) && nombres.includes(cerrar));
  assert(!nombres.includes("lc_reaprobar_factura_proveedor") && !nombres.includes("lc_vincular_costo_proveedor"));
  assertEquals(herramientas.find((x: {name: string}) => x.name === cerrar).annotations.destructiveHint, true);
  for (const extra of [{ factura: id }, { org: id }, { accion: "vincular", factura: id, costo: id }, { forzar: true }]) {
    assertEquals((await pedir(preparar, { ...propuesta, ...extra })).error.code, -32602);
  }
  assertEquals((await pedir(preparar, propuesta)).result.structuredContent.revision, revision);
  for (const extra of [{ autorizacion: "REAPROBAR FACTURA" }, { usuario: cuenta }, { forzar: true }]) {
    assertEquals((await pedir(cerrar, { ...confirma, ...extra })).error.code, -32602);
  }
  assertEquals((await pedir(cerrar, { ...confirma, revision: "b".repeat(64) })).result.structuredContent.error, "MCP_VERSION");
  const respuesta = (await pedir(cerrar, confirma)).result.structuredContent;
  const acuse = respuesta.acuse;
  assertEquals(respuesta.estadoEmbarque, "Cerrado");
  assertEquals(acuse.estadoEmbarque, "Cerrado");
  const antes = pasos.filter(x => x === "cerrar").length;
  assertEquals((await pedir("lc_estado", { id, familia })).result.structuredContent.acuse, acuse);
  assertEquals((await pedir("lc_mis_solicitudes", { familia, embarque: cuenta })).result.structuredContent.total, 1);
  assertEquals((await pedir("lc_mis_solicitudes", { familia, cuenta })).error.code, -32602);
  assertEquals(pasos.filter(x => x === "cerrar").length, antes);
});

Deno.test("Ni lectura modular ni preparación OAuth sin alcance pueden ejecutar decisiones", async () => {
  for (const c of [cliente(false, true, false), cliente(true, false), cliente(false, true, true, true)]) {
    assert(!(await c.pedir()).result.tools.some((t: { name: string }) => t.name === cerrar));
    for (const name of [cerrar, preparar, "lc_reaprobar_factura_proveedor", "lc_vincular_costo_proveedor"]) {
      assertEquals((await c.pedir(name, confirma)).error.code, -32602);
    }
    assertEquals((await c.pedir("lc_estado", { id, familia })).error.code, -32602);
    assertEquals(c.pasos, []);
  }
});

Deno.test("Vincular y reaprobar requieren decisiones distintas incluso en el mismo embarque", async () => {
  const conexion: Invoke = () => Promise.resolve({ data: perfil });
  const permisos = ["vincular"];
  const acciones: string[] = [];
  const canal: Invoke = (_hash, paso, datos) => {
    if (paso === "contexto") return Promise.resolve({ data: { permisos } });
    acciones.push(paso);
    const accion = datos.accion ?? paso;
    return Promise.resolve({ data: { ...vista, accion, factura: cuenta, costo: id, total: 300, saldo: 0,
      folioInterno: "FP-001", acuse: paso === "preparar" ? null : { id, aprobacion: paso === "reaprobar" ? "aprobada" : "pendiente" } } });
  };
  async function llamar(name: string, args: object) {
    const res = await mcp(request("tools/call", { name, arguments: args }), conexion, base, undefined, { operaciones: canal });
    return await res.json();
  }
  const vincular = "lc_vincular_costo_proveedor", aprobar = "lc_reaprobar_factura_proveedor";
  const permiso = { ...confirma, autorizacion: "REAPROBAR FACTURA" };
  assertEquals((await llamar(preparar, { ...propuesta, accion: "vincular", factura: cuenta })).error.code, -32602);
  assertEquals((await llamar(preparar, { ...propuesta, accion: "vincular", factura: cuenta, costo: id })).result.structuredContent.saldo, 0);
  assertEquals((await llamar(vincular, permiso)).error.code, -32602);
  assertEquals((await llamar(vincular, { ...confirma, autorizacion: "VINCULAR COSTO" })).result.structuredContent.acuse.aprobacion, "pendiente");
  assertEquals((await llamar(aprobar, permiso)).error.code, -32602);
  permisos.splice(0, 1, "reaprobar");
  assertEquals((await llamar(preparar, { ...propuesta, accion: "reaprobar", clave: cuenta, factura: cuenta })).result.structuredContent.total, 300);
  assertEquals((await llamar(aprobar, permiso)).result.structuredContent.acuse.aprobacion, "aprobada");
  assertEquals(acciones, ["preparar", "vincular", "preparar", "reaprobar"]);
});
