import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { type Invoke, mcp } from "./handler.ts";
import { base, cuenta, id, request } from "./handler.fixture.ts";

const revisar = "lc_revisar_vinculos_nc", confirmar = "lc_confirmar_vinculos_nc";
const uuidNota = "abababab-abab-4bab-8bab-abababababab";
const revision = "a".repeat(64), autorizacion = "VINCULAR NOTA DE CREDITO";
const motivo = "Cotejo de ambos conceptos y del IVA con los documentos de prueba";
const consulta = { factura: id, nota: cuenta };
const decision = { ...consulta, revision, motivo, autorizacion };
const conceptos = [
  { renglon: 1, descripcion: "[Exp. PRUEBA1 · BL/M: TEST] Flete marítimo Ningbo–Manzanillo…", clave: "78101702",
    base: "251.10", concepto: id, descripcionFactura: "Flete marítimo", expediente: "PRUEBA1", baseFactura: "8370.00" },
  { renglon: 2, descripcion: "Cargos destino", clave: "81141601",
    base: "3.75", concepto: cuenta, descripcionFactura: "Cargos destino", expediente: "PRUEBA1", baseFactura: "125.00" },
];

function cliente(permisos: string[], oauth = false, salida = {}, scope = true) {
  const pasos: string[] = [];
  let acuse: string | null = null;
  const conexion: Invoke = () => Promise.resolve({ data: { preparar: true } });
  const canal: Invoke = (hash, paso, datos) => {
    assertEquals(oauth ? hash === "" : hash.length === 64, true);
    if (paso === "contexto") return Promise.resolve({ data: { permisos } });
    pasos.push(paso);
    if (paso === "atribuir_nc") {
      if (datos.revision !== revision) return Promise.resolve({ data: null, error: "MCP_VERSION" });
      assertEquals(datos, decision);
      acuse = id;
    } else {
      assertEquals(paso, "revisar_nc");
      assertEquals(datos.factura, id);
      assert(datos.nota === cuenta || datos.nota === uuidNota);
    }
    return Promise.resolve({ data: {
      ...consulta, uuidNota, revision, moneda: "USD", folio: "F1", folioNota: "NC1",
      estado: acuse ? "vinculada" : "disponible", bloqueos: [], acuse,
      renglones: conceptos.map(c => ({ ...c, vinculado: !!acuse, privado: "secreto" })),
      xml: "secreto", url: "https://secreto.test", ...salida,
    } });
  };
  async function pedir(name?: string, args: object = {}) {
    const req = request(name ? "tools/call" : "tools/list", name ? { name, arguments: args } : {});
    const r = await mcp(req, conexion, base, oauth ? {
      write: true, profileId: id, challenge: "Bearer", operaciones: scope, tools: t => t,
    } : undefined, { operaciones: canal });
    const body = await r.json();
    assert(!JSON.stringify(body).includes("secreto"));
    return body;
  }
  return { pedir, pasos };
}

for (const oauth of [false, true]) Deno.test("Revisión, confirmación y recuperación de NC por UUID, OAuth=" + oauth, async () => {
  const { pedir, pasos } = cliente(["atribuir_nc"], oauth);
  const tools = (await pedir()).result.tools;
  const buscar = (name: string) => tools.find((t: { name: string }) => t.name === name);
  assertEquals(buscar("lc_preparar_operacion_embarque"), undefined);
  assertEquals(buscar(revisar).annotations.readOnlyHint, true);
  assertEquals(buscar(revisar).annotations.destructiveHint, false);
  assertEquals(buscar(confirmar).annotations.destructiveHint, true);
  const vista = (await pedir(revisar, { ...consulta, nota: uuidNota.toUpperCase() })).result.structuredContent;
  assertEquals(vista.nota, cuenta);
  assertEquals(vista.url, base + "/facturacion/" + id + "?tab=notas-credito");
  assertEquals(vista.renglones, conceptos.map(c => ({ ...c, vinculado: false })));
  assertEquals(vista.acuse, null);
  const previa = await pedir(confirmar, { ...decision, revision: "b".repeat(64) });
  assertEquals(previa.result.structuredContent.error, "MCP_VERSION");
  const result = (await pedir(confirmar, { ...decision, motivo: " " + motivo + " " })).result.structuredContent;
  assertEquals(result.estado, "vinculada");
  assertEquals(result.acuse, id);
  assertEquals((await pedir(revisar, consulta)).result.structuredContent, result);
  assertEquals(pasos, ["revisar_nc", "atribuir_nc", "atribuir_nc", "revisar_nc"]);
});

Deno.test("Permiso por conexión, alcance OAuth y nueva revisión al revocar la acción", async () => {
  const permisos = ["atribuir_nc"];
  const anterior = cliente(permisos);
  assertEquals((await anterior.pedir(revisar, consulta)).result.structuredContent.estado, "disponible");
  permisos.length = 0;
  for (const c of [anterior, cliente(["cerrar", "vincular", "reaprobar"]), cliente(["atribuir_nc"], true, {}, false)]) {
    const tools = (await c.pedir()).result.tools;
    assert(!tools.some((t: { name: string }) => [revisar, confirmar].includes(t.name)));
    assertEquals((await c.pedir(revisar, consulta)).error.code, -32602);
    assertEquals((await c.pedir(confirmar, decision)).error.code, -32602);
    assertEquals(c.pasos, c === anterior ? ["revisar_nc"] : []);
  }
});

Deno.test("No admite instrucciones, renglones arbitrarios ni autorizaciones de otras acciones", async () => {
  const { pedir, pasos } = cliente(["atribuir_nc", "cerrar"]);
  for (const extra of [{ revision: "x" }, { autorizacion: "CERRAR EMBARQUE" }, { motivo: "breve" },
    { motivo: "a".repeat(401) }, { usuario: id }, { organizacion: id }, { renglones: conceptos }]) {
    assertEquals((await pedir(confirmar, { ...decision, ...extra })).error.code, -32602);
  }
  assertEquals((await pedir(revisar, decision)).error.code, -32602);
  assertEquals((await pedir("lc_preparar_operacion_embarque",
    { accion: "atribuir_nc", embarque: cuenta, factura: id, clave: cuenta, motivo })).error.code, -32602);
  assertEquals(pasos, []);
});

Deno.test("Rechaza datos de otro documento y acuses incompletos", async () => {
  for (const salida of [{ factura: cuenta }, { nota: id }, { acuse: null }, { estado: "disponible" },
    { bloqueos: ["concepto_ambiguo"] }, { renglones: [] }, { renglones: [{ ...conceptos[0], vinculado: false }] },
    { renglones: [{ ...conceptos[0], vinculado: true, descripcion: "https://secreto.test" }] }]) {
    const c = cliente(["atribuir_nc"], false, salida);
    const error = (await c.pedir(confirmar, decision)).result.structuredContent;
    assertEquals(error.error, "MCP_NC_SEGUIMIENTO");
    assertEquals(error.retryable, false);
    assertEquals(error.nextAction, revisar);
  }
});

Deno.test("No muestra como disponible una vista incompleta", async () => {
  const c = cliente(["atribuir_nc"], false, { renglones: [{ ...conceptos[0], concepto: null, vinculado: false }] });
  assertEquals((await c.pedir(revisar, consulta)).result.structuredContent.error, "MCP_DATOS");
});

Deno.test("La consulta de un renglón ambiguo muestra el bloqueo y conserva los campos nulos", async () => {
  const ambiguo = { ...conceptos[0], concepto: null, descripcionFactura: null, expediente: null,
    baseFactura: null, vinculado: false };
  const c = cliente(["atribuir_nc"], false, {
    estado: "bloqueada", bloqueos: ["concepto_ambiguo"], renglones: [ambiguo],
  });
  const respuesta = (await c.pedir(revisar, consulta)).result.structuredContent;
  assertEquals(respuesta.bloqueos, ["concepto_ambiguo"]);
  assertEquals(respuesta.renglones, [ambiguo]);
  assertEquals(c.pasos, ["revisar_nc"]);
});

Deno.test("No intenta confirmar dos veces ante pérdida de respuesta o bloqueo", async () => {
  for (const bloqueo of [true, false]) {
    const conexion: Invoke = () => Promise.resolve({ data: { preparar: true } });
    const pasos: string[] = [];
    const operaciones: Invoke = (_hash, paso) => {
      pasos.push(paso);
      if (paso === "contexto") return Promise.resolve({ data: { permisos: ["atribuir_nc"] } });
      return bloqueo ? Promise.resolve({ data: null, error: "MCP_BLOQUEO" }) : Promise.reject(Error("secreto"));
    };
    const req = request("tools/call", { name: confirmar, arguments: decision });
    const r = await mcp(req, conexion, base, undefined, { operaciones });
    const body = await r.json();
    assert(!JSON.stringify(body).includes("secreto"));
    const error = body.result.structuredContent;
    assertEquals(error.error, bloqueo ? "MCP_BLOQUEO" : "MCP_NC_SEGUIMIENTO");
    assertEquals(error.nextAction, revisar);
    assertEquals(error.retryable, false);
    assertEquals(pasos, ["contexto", "atribuir_nc"]);
  }
});
