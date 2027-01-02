import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { mcp, type Invoke } from "./handler.ts";
import { base, cuenta, id, request } from "./handler.fixture.ts";
import type { CanalRep } from "./repAcciones.ts";
import type { ArchivosRep } from "./repDocumentos.ts";
import { listTools, toolCall } from "./tools.ts";

const descargar = "lc_descargar_xml_rep", enviar = "lc_transferir_reps_librepaq";
const org = "00000000-0000-0000-0000-000000000001";
const entrada = { cuenta, uuid: "bbaaccee-0000-4111-8111-111111111111" };
const segunda = { cuenta: id, uuid: "ddccbbff-0000-4111-8111-111111111111" };
const documentos = [entrada, segunda];
const lote = { documentos, referencia: id, confirmar: true };
const xml = "<privado>méxico</privado>";
const resultados = documentos.map((d, i) => ({ uuid: d.uuid.toUpperCase(), estado: i ? "existente" : "archivado" }));

function escenario(modificar: Partial<ArchivosRep> = {}, permisos = [true, true], limitarEn?: number) {
  const lecturas: unknown[] = [], envios: unknown[] = [];
  let consultas = 0;
  const invoke: Invoke = async (_hash, action) => {
    if (action === "contexto") return { data: { preparar: true } };
    if (action === "conectado") return { data: {} };
    assert.equal(action, "consultar");
    if (++consultas === limitarEn) return { data: { error: "MCP_LIMITE", retry_after: 23 } };
    return { data: { cuentas: [{ id: cuenta }, { id }] } };
  };
  const canal: CanalRep = {
    contexto: async () => ({ habilitado: permisos.shift() }),
    ejecutar: async () => { throw Error("No se ejecutan acciones fiscales"); },
    archivos: {
      organizacion: async () => org,
      cargar: async doc => { lecturas.push(doc); return xml; },
      enviar: async body => { envios.push(body); return { resultados }; },
      ...modificar,
    },
  };
  const ejecutar = async (name: string, args: unknown) => {
    const res = await mcp(request("tools/call", { name, arguments: args }), invoke, base, undefined, { canal });
    return (await res.json()).result;
  };
  return { ejecutar, lecturas, envios };
}

Deno.test("XML REP · sólo con permiso fiscal y selección explícita, sin aceptar rutas o XML del cliente", () => {
  for (const name of [descargar, enviar]) {
    assert(!listTools(true).some(t => t.name === name));
    assert(!listTools(false, true).some(t => t.name === name));
    const t = listTools(true, true).find(t => t.name === name)!;
    assert.equal(t.annotations.readOnlyHint, name === descargar);
    assert(t.annotations.openWorldHint && t.annotations.idempotentHint && !t.annotations.destructiveHint);
  }
  for (const dato of [{ org }, { xml }, { path: "/tmp/xml" }, { cuenta: "invalida" }]) {
    assert.equal(toolCall(descargar, { ...entrada, ...dato }, true, true), null);
    assert.equal(toolCall(enviar, { ...lote, documentos: [{ ...entrada, ...dato }] }, true, true), null);
  }
  for (const dato of [{ confirmar: false }, { referencia: "" }, { documentos: [] }, { documentos: Array(11).fill(entrada) },
    { documentos: [entrada, { ...entrada, uuid: entrada.uuid.toUpperCase() }] }]) {
    assert.equal(toolCall(enviar, { ...lote, ...dato }, true, true), null);
  }
});

Deno.test("XML REP · el contenido binario sólo aparece en el recurso de descarga", async () => {
  const c = escenario();
  const r = await c.ejecutar(descargar, entrada);
  assert.equal(r.content.length, 2);
  assert.equal(r.content[1].type, "resource");
  assert.equal(r.content[1].resource.mimeType, "application/xml");
  assert.equal(Buffer.from(r.content[1].resource.blob, "base64").toString(), xml);
  assert.equal(r.structuredContent.nombre, "REP-" + entrada.uuid.toUpperCase() + ".xml");
  assert.equal(r.structuredContent.bytes, Buffer.byteLength(xml));
  assert.match(r.structuredContent.sha256, /^[0-9a-f]{64}$/);
  assert(!JSON.stringify([r.structuredContent, r.content[0]]).includes("privado"));
  assert.equal(c.envios.length, 0);
});

Deno.test("XML REP · un solo envío privado con cuentas distintas y acuse exacto", async () => {
  const c = escenario();
  const r = await c.ejecutar(enviar, lote);
  assert.deepEqual(c.lecturas, documentos.map(d => ({ org, cuenta: d.cuenta, uuid: d.uuid.toUpperCase() })));
  assert.deepEqual(c.envios, [{ org, referencia: id, documentos: resultados.map(({ uuid }) => ({ uuid, xml })) }]);
  assert.deepEqual(r.structuredContent, { resultados });
  assert.equal(r.content.length, 1);
  assert(!JSON.stringify(r).includes("privado"));
  assert(!JSON.stringify(r).includes(org));
});

Deno.test("XML REP · cambio de permiso, cuenta ajena o archivo incompleto impiden todo envío", async () => {
  for (const c of [escenario({}, [false]), escenario({}, [true, false]),
    escenario({ cargar: async d => d.cuenta === id ? "" : xml }),
    escenario({ cargar: async () => "é".repeat(524289) }),
    escenario({ cargar: async () => { throw Error(xml); } })]) {
    const r = await c.ejecutar(enviar, lote);
    assert(r.isError && !JSON.stringify(r).includes("privado"));
    assert.equal(c.envios.length, 0);
  }
  const ajeno = escenario();
  assert((await ajeno.ejecutar(descargar, { ...entrada, cuenta: crypto.randomUUID() })).isError);
  assert.equal(ajeno.lecturas.length, 0);
});

Deno.test("XML REP · un límite en cualquiera de las verificaciones informa la espera y detiene el envío", async () => {
  for (const verificacion of [1, 2]) {
    const c = escenario({}, [true, true], verificacion);
    const r = await c.ejecutar(enviar, lote);
    assert.equal(r.isError, true);
    assert.deepEqual(r.structuredContent, { error: "MCP_LIMITE", retryable: true, nextAction: "wait", retry_after: 23 });
    assert.equal(c.lecturas.length, verificacion === 1 ? 0 : documentos.length);
    assert.equal(c.envios.length, 0);
  }
});

Deno.test("XML REP · acuse incompleto, repetido, desordenado, con datos extra o perdido es incierto", async () => {
  for (const respuesta of [{ resultados: resultados.slice(1) }, { resultados: [...resultados].reverse() },
    { resultados: [resultados[0], resultados[0]] }, { resultados, xml }, null]) {
    const c = escenario({ enviar: async () => { if (!respuesta) throw Error(xml); return respuesta; } });
    const r = await c.ejecutar(enviar, lote);
    assert(r.isError && !JSON.stringify(r).includes("privado"));
    assert.equal(r.structuredContent.error, "MCP_REP_BOVEDA");
  }
});
