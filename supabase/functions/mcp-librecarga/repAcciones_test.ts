import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { base, cuenta, id, request } from "./handler.fixture.ts";
import { type Invoke, mcp } from "./handler.ts";
import { conRep, revisionDeVista } from "./rep.ts";
import { type CanalRep, type OperacionRep } from "./repAcciones.ts";
import { listTools, toolCall } from "./tools.ts";
import { nuevo, original } from "../_shared/repSustitucion.fixture.ts";

const alta = "lc_timbrar_sustituto_rep", baja = "lc_cancelar_original_rep", ver = "lc_actualizar_sustitucion_rep";
const args = { cuenta, solicitud: id, original };
const contexto = { habilitado: true, org: "00000000-0000-0000-0000-000000000001", actor: cuenta, cuenta,
  pago: id, original, revision: "a".repeat(64), versionBanco: "b".repeat(64), ambiente: "live", folioOriginal: "P22" };
const revision = await revisionDeVista(contexto.revision, contexto.versionBanco);
const emitir = { ...args, revision, autorizacion: "TIMBRAR SUSTITUTO" };
const cancelar = { ...args, revision, sustituto: nuevo, autorizacion: "CANCELAR ORIGINAL" };
const vigente = { original, fuente: "SAT" as const, estado: "Vigente" as const, cancelabilidad: "No cancelable" as const,
  estatusCancelacion: "En proceso", consultadoEl: "2026-12-29T21:08:04Z" };

function cliente({ write = true, oauth = false, scope = true, limitarEn = 0 } = {}) {
  const estado = { original, pago: id, documento: cuenta, repActual: original, estadoRep: "Timbrado",
    fase: "sin_intento", solicitud: id, recibido: 116, moneda: "USD", conciliado: true, movimiento: cuenta,
    abono: 116, acuseArchivado: false, xmlArchivado: false, estadoPropuesta: "pendiente", vence: "2030-01-01",
    timbrado: null as string | null, sustituto: null as string | null, solicitado: null, cerrado: null,
    respaldo_nuevo: "/privado" };
  const auth = { ...contexto };
  const operaciones: OperacionRep[] = [];
  let consultas = 0;
  const canal: CanalRep = {
    contexto: async (hash, solicitud, buscar) => {
      assertEquals(hash.length, oauth ? 0 : 64);
      if (buscar) return { habilitado: auth.habilitado, solicitud: buscar.cuenta === cuenta ? id : null };
      if (!solicitud) return { habilitado: auth.habilitado };
      return { ...auth, folioSustituto: estado.sustituto ? "P188" : null, interno: "privado" };
    },
    ejecutar: async op => {
      operaciones.push(op);
      if (op.paso === "timbrar") Object.assign(estado, { fase: "emitido", estadoPropuesta: "utilizada",
        timbrado: "2026-12-29T21:06:00Z", xmlArchivado: true, sustituto: nuevo });
      if (op.paso === "cancelar") estado.fase = "cancelando";
      return op.paso === "consultar" ? { vigenciaSat: vigente } : {};
    },
  };
  const rpc: Invoke = async (_hash, action, d) => {
    if (action === "contexto") return { data: { preparar: write } };
    if (action === "conectado") return { data: {} };
    assertEquals([action, d.vista], ["consultar", "rep_estado"]);
    if (++consultas === limitarEn) return { data: { error: "MCP_LIMITE", retry_after: 21 } };
    return { data: estado };
  };
  const invocar = conRep(rpc, async () => null);
  const llamar = async (name?: string, data?: object) => {
    const req = name ? request("tools/call", { name, arguments: data }) : request("tools/list");
    const response = await mcp(req, invocar, base, oauth ? {
      profileId: cuenta, write, rep: scope, challenge: "Bearer", tools: t => t,
    } : undefined, { canal });
    const body = await response.json();
    for (const campo of [contexto.revision, contexto.versionBanco, "privado", "respaldo_nuevo", contexto.org]) {
      assert(!JSON.stringify(body).includes(campo));
    }
    return body.error ?? body.result.structuredContent ?? body.result.tools;
  };
  return { auth, operaciones, estado, llamar, canal };
}

Deno.test("sustitución MCP exige permiso específico y dos confirmaciones distintas", async () => {
  for (const opciones of [{ write: false }, { oauth: true, scope: false }]) {
    const c = cliente(opciones);
    assert(!(await c.llamar()).some((t: { name: string }) => t.name === alta));
    assertEquals((await c.llamar(alta, emitir)).code, -32602);
    assertEquals(c.operaciones.length, 0);
  }
  for (const name of [alta, baja, ver]) {
    assert(!listTools(true).some(x => x.name === name));
    const t = listTools(true, true).find(x => x.name === name)!;
    assert(t.annotations.openWorldHint && !t.annotations.readOnlyHint);
    assertEquals(t.annotations.destructiveHint, name !== ver);
    for (const campo of ["pago", "ambiente", "actor", "confirmar", "monto", "tipoCambio", "paso", "org"]) {
      const entrada = name === alta ? emitir : name === baja ? cancelar : args;
      assertEquals(toolCall(name, { ...entrada, [campo]: id }, true, true), null);
    }
  }
  assertEquals(toolCall(alta, { ...args, revision }, true, true), null);
  assertEquals(toolCall(baja, { ...cancelar, autorizacion: emitir.autorizacion }, true, true), null);
  assertEquals(toolCall(ver, emitir, true, true), null);
});

for (const oauth of [false, true]) {
  Deno.test("MCP conserva un solo timbre y cancelación, sigue el SAT · OAuth " + oauth, async () => {
    const c = cliente({ oauth });
    assert((await c.llamar()).some((t: { name: string }) => t.name === alta));
    assertEquals((await c.llamar(baja, cancelar)).error, "MCP_REP_VERSION");
    assertEquals((await c.llamar(alta, emitir)).folioSustituto, "P188");
    assertEquals((await c.llamar(alta, emitir)).fase, "emitido");
    assertEquals((await c.llamar(baja, { ...cancelar, sustituto: cuenta })).error, "MCP_REP_VERSION");
    assertEquals((await c.llamar(baja, cancelar)).fase, "cancelando");
    assertEquals((await c.llamar(baja, cancelar)).fase, "cancelando");
    const r = await c.llamar(ver, args);
    assertEquals(r.vigenciaSat, vigente);
    assertEquals(r.requiereRevisionHumana, false);
    assertEquals(c.operaciones.map(o => o.paso), ["timbrar","cancelar","consultar"]);
    assertEquals(c.operaciones[1].sustituto, nuevo);
  });
}

Deno.test("MCP revalida contexto, solicitud, abono, revisión y permiso antes de emitir", async () => {
  const c = cliente();
  c.auth.habilitado = false;
  assert(!(await c.llamar()).some((t: { name: string }) => t.name === alta));
  assertEquals((await c.llamar(alta, emitir)).error, "MCP_REP_PERMISO");
  c.auth.habilitado = true;
  for (const campo of ["cuenta", "original", "solicitud"]) {
    assertEquals((await c.llamar(alta, { ...emitir, [campo]: nuevo })).error.startsWith("MCP_REP_"), true);
  }
  c.auth.versionBanco = "e".repeat(64);
  assertEquals((await c.llamar(alta, emitir)).error, "MCP_REP_VERSION");
  c.auth.versionBanco = contexto.versionBanco;
  c.estado.conciliado = false;
  assertEquals((await c.llamar(alta, emitir)).error, "MCP_REP_BANCO");
  c.estado.conciliado = true;
  c.estado.estadoPropuesta = "vencida";
  assertEquals((await c.llamar(alta, emitir)).error, "MCP_REP_VERSION");
  assertEquals(c.operaciones, []);
});

Deno.test("seguimiento sin clave sólo recupera una solicitud propia y conserva avisos de XML y del SAT", async () => {
  const c = cliente();
  const buscar = { cuenta, original };
  assertEquals((await c.llamar(ver, { ...buscar, cuenta: nuevo })).error, "MCP_REP_SOLICITUD");
  assertEquals(c.operaciones.length, 0);
  const inicial = await c.llamar(ver, buscar);
  assertEquals(inicial.solicitud, id);
  assertEquals(inicial.revision, revision);
  assert(inicial.siguientePaso.includes("No autorices"));
  await c.llamar(alta, emitir);
  assert((await c.llamar(ver, buscar)).siguientePaso.includes("No autorices"));
  c.estado.fase = "cancelando";
  for (const estatusCancelacion of ["Solicitud rechazada", "Plazo vencido"]) {
    c.canal.ejecutar = async () => ({ vigenciaSat: { ...vigente, estatusCancelacion } });
    const r = await c.llamar(ver, buscar);
    assert(r.requiereRevisionHumana && r.siguientePaso.includes("Contabilidad"));
  }
  c.canal.ejecutar = async () => ({ vigenciaSat: { ...vigente, estado: "Cancelado" } });
  const acuse = await c.llamar(ver, buscar);
  assert(!acuse.requiereRevisionHumana && acuse.siguientePaso.includes("guardar el acuse"));
  c.estado.fase = "emitiendo";
  c.canal.ejecutar = async () => ({ pendiente: "Revisa el IVA del XML." });
  assertEquals((await c.llamar(ver, buscar)).pendiente, "Revisa el IVA del XML.");
});

Deno.test("La excepción SAT de relación 04 exige evidencia del servidor, el mismo REP y autorización independiente", async () => {
  const c = cliente();
  const sat = { ...vigente, estatusCancelacion: null };
  c.canal.ejecutar = async () => ({ vigenciaSat: sat, cancelacionPorSustitucion: true });
  assert((await c.llamar(ver, args)).siguientePaso.includes("No autorices"));
  Object.assign(c.estado, { fase: "emitido", estadoPropuesta: "utilizada", timbrado: "2026-12-29T21:06:00Z",
    xmlArchivado: true, sustituto: nuevo });
  const r = await c.llamar(ver, args);
  assert(r.cancelacionPorSustitucion && r.requiereRevisionHumana && r.siguientePaso.includes("motivo 01"));
  assertEquals([r.original, r.sustituto, r.vigenciaSat], [original, nuevo, sat]);
  for (const respuesta of [{ vigenciaSat: sat }, { vigenciaSat: vigente, cancelacionPorSustitucion: true },
    { vigenciaSat: { ...sat, original: nuevo }, cancelacionPorSustitucion: true }]) {
    c.canal.ejecutar = async () => respuesta;
    const bloqueado = await c.llamar(ver, args);
    assert(!bloqueado.cancelacionPorSustitucion && bloqueado.siguientePaso.includes("No autorices"));
  }
});

Deno.test("pérdida de respuesta o SAT no verificable nunca invita a repetir", async () => {
  const c = cliente();
  c.canal.ejecutar = () => Promise.resolve({ error: "MCP_REP_VIGENCIA" });
  assertEquals((await c.llamar(alta, emitir)).error, "MCP_REP_VIGENCIA");
  c.canal.ejecutar = () => Promise.reject(new Error("privado"));
  const r = await c.llamar(alta, emitir);
  assertEquals([r.error, r.retryable, r.nextAction], ["MCP_REP_SEGUIMIENTO", false, ver]);
  c.estado.fase = "emitiendo";
  c.estado.estadoPropuesta = "utilizada";
  assertEquals((await c.llamar(alta, emitir)).fase, "emitiendo");
});

Deno.test("sustitución REP publica la espera antes de operar y conserva el seguimiento después de emitir", async () => {
  const antes = cliente({ limitarEn: 1 });
  assertEquals(await antes.llamar(alta, emitir), { error: "MCP_LIMITE", retryable: true, nextAction: "wait", retry_after: 21 });
  assertEquals(antes.operaciones.length, 0);
  const despues = cliente({ limitarEn: 2 });
  const r = await despues.llamar(alta, emitir);
  assertEquals([r.error, r.retryable, r.nextAction], ["MCP_REP_SEGUIMIENTO", false, ver]);
  assertEquals(despues.operaciones.length, 1);
});
