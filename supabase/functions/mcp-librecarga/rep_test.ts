import catalogo from "./catalogo.fixture.json" with { type: "json" };
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { factura, fuente, nuevo, original, pago } from "../_shared/repSustitucion.fixture.ts";
import { prepararSustitucion, revisionSustitucion } from "../_shared/documentoSustituto.ts";
import { type consultarVigenciaRep, type VigenciaRep, vigenciaNoVerificable } from "../_shared/vigenciaRep.ts";
import { base, cuenta, id, request } from "./handler.fixture.ts";
import { mcp, type Invoke } from "./handler.ts";
import { listTools, toolCall } from "./tools.ts";
import { conRep } from "./rep.ts";

const ver = "lc_previsualizar_sustitucion_rep";
const preparar = "lc_preparar_sustitucion_rep";
const estado = "lc_consultar_sustitucion_rep";
const args = { cuenta, original };
const orgHistorica = "00000000-0000-0000-0000-000000000001";
const cobro = { ...pago, organization_id: orgHistorica, id, factura_id: factura.uuid_fiscal, rep_xml_backup_path: orgHistorica+"/rep/"+original+".xml" };
const f = { ...factura, cliente_id: id };
const datos = { emisor: "pac", pago: cobro, factura: f, versionBanco: "b".repeat(64), conciliado: true, movimiento: id, abono: pago.monto };
const tracking = { pago: id, documento: f.uuid_fiscal, original, sustituto: null, repActual: original, estadoRep: "Timbrado",
  fase: "sin_intento", solicitado: null, timbrado: null, cerrado: null, acuseArchivado: false, xmlArchivado: false,
  recibido: pago.monto, moneda: "MXN", conciliado: true, movimiento: id, abono: pago.monto,
  solicitud: id, vence: "2030-01-01T00:00:00Z", estadoPropuesta: "pendiente", acuse: "privado/acuse.xml" };

const vigente: VigenciaRep = { original, fuente: "SAT", estado: "Vigente", cancelabilidad: "Cancelable sin aceptación",
  estatusCancelacion: null, consultadoEl: "2026-12-29T13:01:00.000Z" };
const reales = { ...datos, pago: { ...cobro, ambiente: "live" } };

function cliente(write = true, oauth = false, origen: object = datos, xml = fuente,
  { consultar = entrada => Promise.resolve(vigenciaNoVerificable(entrada.original)), paridadPuente }:
    { consultar?: typeof consultarVigenciaRep; paridadPuente?: object } = {}) {
  const llamadas: string[] = [];
  const consultas: Parameters<typeof consultarVigenciaRep>[0][] = [];
  const propuestas: Record<string, unknown>[] = [];
  const rpc: Invoke = (_hash, action, data) => {
    if (action === "contexto") return Promise.resolve({ data: { preparar: write } });
    if (action === "conectado") return Promise.resolve({ data: { ok: true } });
    llamadas.push(String(data.vista ?? data.accion));
    if (action === "consultar" && data.vista === "rep_fuente") return Promise.resolve({ data: { ...origen, secreto: "privado" } });
    if (action === "consultar" && data.vista === "rep_estado") return Promise.resolve({ data: { ...tracking, fase: "finalizada", paridadPuente,
      sustituto: nuevo, repActual: nuevo, orgAcuse: orgHistorica, acuseArchivado: true, xmlArchivado: true, estadoPropuesta: "utilizada" } });
    if (action !== "preparar" || data.accion !== "proponer_rep") throw new Error("Operación inesperada");
    propuestas.push(data);
    return Promise.resolve({ data: tracking });
  };
  const invoke = conRep(rpc, ruta => {
    if (ruta === orgHistorica + "/rep/" + original + "-acuse.xml") return Promise.resolve(new Blob(["<Acuse><UUID>" + original + "</UUID></Acuse>"]));
    llamadas.push("xml");
    assert([cobro.rep_xml_backup_path, cuenta + "/rep/" + original + ".xml"].includes(ruta));
    return Promise.resolve(new Blob([xml]));
  }, entrada => {
    consultas.push(entrada);
    return consultar(entrada);
  });
  async function llamar(name: string, argumentos: object) {
    const res = await mcp(request("tools/call", { name, arguments: argumentos }), invoke, base,
      oauth ? { write, profileId: id, challenge: "Bearer", tools: t => t } : undefined);
    const body = await res.json();
    for (const secreto of ["rep_xml_backup_path", "privado", "rfc_cliente", f.rfc_cliente, "GODE561231GR8", "facturapi_rep_id", "versionBanco", "CLIENTE PRUEBA"]) {
      assert(!JSON.stringify(body).includes(secreto), secreto);
    }
    return body.error ?? body.result.structuredContent;
  }
  return { llamar, llamadas, propuestas, consultas };
}

Deno.test("catálogo MCP con permisos de consulta y preparación, sin acciones fiscales", () => {
  const solo = listTools(false), todas = listTools(true);
  for (const name of [ver, estado]) assert(solo.find(x => x.name === name)?.annotations.readOnlyHint);
  assertEquals(todas.filter(t => t.annotations.openWorldHint).map(t => t.name), ["lc_archivar_xml_boveda", ver]);
  assert(!solo.some(x => x.name === preparar));
  assertEquals(todas.find(x => x.name === preparar)?.annotations.readOnlyHint, false);
  assertEquals(todas.map(t => t.name).sort(), [...catalogo.lectura, ...catalogo.preparacion].sort());
  assertEquals(toolCall(ver, { ...args, cuenta: orgHistorica }, true), null);
  assertEquals(toolCall(ver, { ...args, original: orgHistorica }, true), null);
  assertEquals(toolCall(ver, { ...args, organization_id: orgHistorica }, true), null);
  for (const name of [ver, estado, preparar, "lc_timbrar_rep", "lc_cancelar_rep"]) {
    for (const campo of ["confirmar", "pago", "monto", "ruta", "accion", "vista", "organizacion", "sustitucion", "vigenciaSat", "emisor", "receptor"]) {
      const input = name === preparar ? { ...args, clave: id, revision: "0".repeat(64) } : args;
      assertEquals(toolCall(name, { ...input, [campo]: "inyectado" }, true), null);
    }
  }
});

for (const oauth of [true, false]) {
  Deno.test("Un canje completo no oculta una diferencia de tasas del puente · OAuth " + oauth, async () => {
    const p = { estado: "discrepancia", discrepancia: true, moneda: "USD", fechaPago: "2026-08-31",
      tcCobro: 17.12, tcRep: 17.1092, origenCobro: "pago", origenRep: "rep_sustituto" };
    const c = cliente(false, oauth, datos, fuente, { paridadPuente: { ...p, respaldo: "privado", aviso: "privado" } });
    const r = await c.llamar(estado, args);
    assertEquals([r.fase, r.requiereRevisionHumana], ["finalizada", true]);
    assertEquals(r.paridadPuente, { ...p, aviso: "El cobro y el REP tienen tasas distintas. Revisa ambos respaldos con Contabilidad." });
    assertEquals(c.llamadas, ["rep_estado"]);
    assertEquals(c.consultas, []);
    assertEquals(c.propuestas, []);
  });

  Deno.test("la vista consulta el SAT con la identidad del XML sin publicar RFC · OAuth " + oauth, async () => {
    const c = cliente(false, oauth, reales, fuente, { consultar: () => Promise.resolve({ ...vigente, crudo: "privado" }) });
    const r = await c.llamar(ver, args);
    assertEquals(c.consultas, [{ original, ambiente: "live", emisor: "GODE561231GR8", receptor: f.rfc_cliente }]);
    assertEquals([r.vigenciaSat, r.avisoSat, r.puedePreparar], [vigente, null, true]);
    assertEquals(c.llamadas, ["rep_fuente", "xml"]);
  });

  Deno.test("vista, revisión humana y acuse local sin llamar al PAC · " + (oauth ? "OAuth" : "clave"), async () => {
    const solo = cliente(false, oauth);
    const previa = await solo.llamar(ver, args);
    assertEquals([previa.anterior, previa.recibido, previa.diferenciaRepMenosCobro, previa.aplicado, previa.saldo,
      previa.equivalencia], [23144.70, 23141.03, 3.67, 1356.45, 0, 0.0586166649]);
    assertEquals(solo.llamadas, ["rep_fuente","xml"]);
    const d = { ...args, revision: previa.revision, clave: cuenta };
    assertEquals((await solo.llamar(preparar, d)).code, -32602);
    const c = cliente(true, oauth);
    const propuesta = await c.llamar(preparar, d);
    assertEquals(propuesta.enlaceRevision, base + "/facturacion/" + f.uuid_fiscal + "?tab=cobros&mcpRep=" + id + "&pago=" + id + "&original=" + original + "#cobro-" + id);
    assertEquals(c.propuestas[0].revision, await revisionSustitucion(cobro,"pac",prepararSustitucion(cobro,f,fuente,"pac")));
    const cierre = await c.llamar(estado, { ...args, solicitud:id });
    assertEquals([cierre.acuseArchivado,cierre.conciliado,cierre.repActual,cierre.enlaceRevision], [true,true,nuevo,undefined]);
    assertEquals(cierre.requiereRevisionHumana, false);
    assertEquals(cierre.fuenteRep, "Registro local · sin fecha de verificación");
    assertEquals(cierre.verificadoRepEl, null);
    assertEquals(cierre.acuse.sha256.length,64);
    assertEquals(cierre.orgAcuse,undefined);
    assertEquals(c.llamadas, ["rep_fuente","xml","proponer_rep","rep_estado"]);
    assertEquals(c.consultas, []);
    assertEquals(c.propuestas[0].vigenciaSat, undefined);
    assertEquals(c.propuestas.length,1);
  });
}

Deno.test("cada lectura consulta de nuevo sin alterar la revisión ni otorgar autorización fiscal", async () => {
  const resultados: VigenciaRep[] = [vigente, { ...vigente, estado: "Cancelado", cancelabilidad: null },
    { ...vigente, estatusCancelacion: "En proceso" }, { ...vigente, cancelabilidad: "No cancelable" },
    { ...vigente, original: nuevo }];
  const c = cliente(true, false, reales, fuente, { consultar: () => {
    const siguiente = resultados.shift();
    return siguiente ? Promise.resolve(siguiente) : Promise.reject(new Error("privado"));
  } });
  const previa = await c.llamar(ver, args);
  for (const estado of ["Cancelado", "Vigente", "Vigente", "No verificable", "No verificable"]) {
    const r = await c.llamar(ver, args);
    assertEquals([r.revision, r.puedePreparar, r.vigenciaSat.original, r.vigenciaSat.estado], [previa.revision, true, original, estado]);
    assert(r.avisoSat.includes("autorizar"));
    if (estado === "No verificable") assertEquals([r.vigenciaSat.consultadoEl, r.vigenciaSat.cancelabilidad], [null, null]);
  }
  assertEquals(c.consultas.length, 6);
  assertEquals(c.propuestas, []);
});

Deno.test("un XML que no coincide con el REP impide la consulta externa", async () => {
  const c = cliente(false, false, reales, fuente.replace(original, nuevo));
  assertEquals((await c.llamar(ver, args)).error, "MCP_REP_ORIGEN");
  assertEquals(c.consultas, []);
});

Deno.test("si ya coincide no propone otra emisión y enlaza al cobro", async () => {
  const c = cliente(true, false, datos, fuente.replaceAll("23144.70", "23141.03"));
  const r = await c.llamar(ver, args);
  assertEquals([r.puedePreparar, r.bloqueo, r.diagnostico.codigo], [false, "MCP_REP_COINCIDE", "REP_COINCIDE"]);
  assertEquals(r.cobro, base + "/facturacion/" + f.uuid_fiscal + "?tab=cobros#cobro-" + id);
  assertEquals(c.propuestas, []);
});

Deno.test("un cambio de banco o XML invalida la revisión y los datos incompletos fallan cerrados", async () => {
  const { revision } = await cliente().llamar(ver, args);
  for (const c of [cliente(true,false,{...datos,versionBanco:"c".repeat(64)}),
    cliente(true,false,datos,fuente.replaceAll("23144.70","23140.00")),cliente(true,false,datos,"<xml/>"),
    cliente(true,false,datos,fuente.replaceAll("23144.70","23141.03")),
    cliente(true,false,{...datos,pago:{ ...cobro, rep_xml_backup_path:"ajena/rep/"+original+".xml" }}),
    cliente(true,false,{...datos,conciliado:false})]) {
    const r = await c.llamar(preparar, { ...args, revision, clave:id });
    assert(["MCP_REP_VERSION","MCP_REP_COINCIDE","MCP_REP_ORIGEN"].includes(r.error));
    assertEquals(c.propuestas.length,0);
  }
});

Deno.test("sólo un identificador de empresa válido y la ruta de esa empresa permiten leer el XML", async () => {
  for (const org of ["00000000-0000-0000-0000-000000000000", "otra/../empresa", cuenta]) {
    const c = cliente(true, false, { ...datos, pago: { ...cobro, organization_id: org,
      rep_xml_backup_path: (org === cuenta ? orgHistorica : org) + "/rep/" + original + ".xml" } });
    assertEquals((await c.llamar(ver, args)).error, "MCP_REP_ORIGEN");
    assertEquals(c.llamadas, ["rep_fuente"]);
    assertEquals(c.consultas, []);
  }
  const moderno = cliente(true, false, { ...datos, pago: { ...cobro, organization_id: cuenta,
    rep_xml_backup_path: cuenta + "/rep/" + original + ".xml" } });
  assertEquals((await moderno.llamar(ver, args)).diferenciaRepMenosCobro, 3.67);
});
