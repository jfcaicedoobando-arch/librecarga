import { assert, assertEquals, assertNotEquals, assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { pagoUsd, facturaUsd, facturaXml, repXml } from "../_shared/repFiscal.fixture.ts";
import { original } from "../_shared/repSustitucion.fixture.ts";
import { calcularFiscalRep, publicarVistaRep } from "../_shared/fuenteFiscalRep.ts";
import { vigenciaNoVerificable } from "../_shared/vigenciaRep.ts";
import { base as dominio, cuenta, id, request } from "./handler.fixture.ts";
import { mcp } from "./handler.ts";
import { conRep } from "./rep.ts";

const pago = { ...pagoUsd, id, organization_id: cuenta, factura_id: facturaUsd.uuid_fiscal,
  rep_xml_backup_path: cuenta + "/rep/" + original + ".xml" };
const factura = { ...facturaUsd, cliente_id: id, fecha_emision: "2026-08-01", total: 116,
  factura_xml_backup_path: cuenta + "/emitidas/" + facturaUsd.uuid_fiscal + ".xml" };
const datos = { pago, factura, emisor: "pac", conciliado: true, fechaDisputada: false, versionBanco: "a".repeat(64),
  versionFuente: "b".repeat(64), movimiento: id, abono: 116, dof: { fecha: pago.fecha_pago,
    fecha_publicacion_usd: "2026-08-13", usd_mxn: 17, origen: "cron", fuente: "sidof_158" },
  pagosPrevios: 0, numeroPagosPrevios: 0, notasCredito: 0 };
const leer = async (ruta: string) => ruta === factura.factura_xml_backup_path ? new Blob([facturaXml])
  : ruta === pago.rep_xml_backup_path ? new Blob([repXml]) : null;
const base = { cuenta, original: original.toLowerCase() };
const ver = { ...base, vista: "rep_previa" };
const accion = { ...base, accion: "proponer_rep", clave: id };
const satPruebas = () => Promise.resolve({ ...vigenciaNoVerificable(original), estado: "Pruebas" as const });

function prueba() {
  const solicitudes: Record<string, unknown>[] = [];
  const raw: Record<string, unknown> = { ...datos };
  const invocar = conRep(async (_hash, accion, parametros) => {
    if (accion === "consultar" && parametros.vista === "rep_fuente") return { data: raw };
    solicitudes.push(parametros);
    return { data: { pago: id, documento: pago.factura_id, original, sustituto: null, repActual: original, estadoRep: "Timbrado",
      fase: "sin_intento", solicitado: null, timbrado: null, cerrado: null, acuseArchivado: false, xmlArchivado: false,
      recibido: 116, moneda: "USD", conciliado: true, movimiento: id, abono: 116, solicitud: id,
      vence: "2030-01-01T00:00:00Z", estadoPropuesta: "pendiente" } };
  }, leer, satPruebas);
  return { raw, solicitudes, vista: () => invocar("hash", "consultar", ver),
    proponer: (revision: unknown) => invocar("hash", "preparar", { ...accion, revision }) };
}

Deno.test("MCP y navegador usan la misma revisión privada, aun cuando coincide el importe", async () => {
  const t = prueba();
  const r = await t.vista();
  assert(r.data);
  assertEquals([r.data.diferenciaRepMenosCobro, r.data.puedePreparar], [0, true]);
  assertEquals(r.data.vigenciaSat, await satPruebas());
  assert(String(r.data.avisoSat).includes("pruebas"));
  for (const privado of ["versionBanco", "huellas", "versionFuente", "respaldo", "xmlFactura", "rfc_cliente", "AAA010101AAA", "BBB010101BBB", ".xml"]) {
    assert(!JSON.stringify(r.data).includes(privado), privado);
  }
  assertEquals(t.solicitudes.length, 0);
  const web = await calcularFiscalRep(pago, factura, "pac", datos, { descargar: leer });
  assertNotEquals(r.data.revision, web.revision);
  const salida = await t.proponer(r.data.revision);
  assertEquals(salida.data?.solicitud, id);
  assertEquals(t.solicitudes[0].revision, web.revision);
  assertEquals(t.solicitudes[0].fiscal, web.fiscal);
  assertEquals(t.solicitudes[0].versionBanco, datos.versionBanco);
  assertEquals(t.solicitudes[0].vigenciaSat, undefined);
});

Deno.test("MCP diagnostica antes de vincular. Bloquea cambios de evidencia y fecha disputada", async () => {
  const t = prueba();
  const r = await t.vista();
  assert(r.data);
  t.raw.versionFuente = "c".repeat(64);
  assertEquals((await t.proponer(r.data.revision)).error, "MCP_REP_VERSION");
  Object.assign(t.raw, { conciliado: false, movimiento: null, abono: null });
  const sinBanco = (await t.vista()).data;
  assertEquals([sinBanco?.puedePreparar, sinBanco?.bloqueo], [false, "MCP_REP_BANCO"]);
  assertEquals(sinBanco?.diagnostico, { codigo: "REP_BANCO", campo: "conciliado", origen: "Aplicaciones bancarias",
    accion: "Revisar abono", destino: "cobro" });
  assertEquals((await t.proponer(sinBanco?.revision)).error, "MCP_REP_BANCO");
  t.raw.fechaDisputada = true;
  assertEquals((await t.vista()).error, "MCP_REP_FECHA");
  t.raw.fechaDisputada = false;
  t.raw.dof = null;
  assertEquals((await t.vista()).error, "MCP_REP_TASA");
  t.raw.dof = { fecha: pago.fecha_pago, usd_mxn: 17 };
  assertEquals((await t.vista()).error, "MCP_REP_TASA");
  t.raw.dof = datos.dof;
  t.raw.factura = { ...factura, factura_xml_backup_path: pago.rep_xml_backup_path };
  assertEquals((await t.vista()).error, "MCP_REP_XML");
  assertEquals(t.solicitudes, []);
});

Deno.test("respaldo manual con precisión y fuente obligatorias queda congelado durante la recuperación", async () => {
  const sinDof = { ...datos, dof: null };
  const soporte = { tipoCambio: 17.123456, referencia: "Soporte-2026" };
  for (const invalido of [1, 17.1234567, 41]) {
    await assertRejects(() => calcularFiscalRep(pago, factura, "pac", sinDof,
      { descargar: leer, soporte: { ...soporte, tipoCambio: invalido } }), Error, "REP_TASA");
  }
  await assertRejects(() => calcularFiscalRep(pago, factura, "pac", sinDof,
    { descargar: leer, soporte: { ...soporte, referencia: "" } }), Error, "REP_TASA");
  const primera = await calcularFiscalRep(pago, factura, "pac", sinDof, { descargar: leer, soporte });
  const otra = await calcularFiscalRep(pago, factura, "pac", datos, { descargar: leer, intento: primera.fiscal });
  assertEquals(otra.revision, primera.revision);
  assertEquals(otra.fiscal.calculo.tipoCambio, soporte.tipoCambio);
  assertEquals(otra.fiscal.calculo.fuente, "Soporte · " + soporte.referencia);
});

async function cotejarFechas(registro: string | null, oauth: boolean, xml: string, acceso = true) {
  let consultado = false;
  const fuente = { ...datos, pago: { ...pago, fecha_pago: "2026-08-26" },
    factura: { ...factura, fecha_emision: registro }, dof: { ...datos.dof, fecha: "2026-08-26", fecha_publicacion_usd: "2026-08-25" } };
  const invoke = conRep(async (_h, operacion, args) => {
    if (operacion === "contexto") return { data: { preparar: false } };
    assertEquals([operacion, args.vista], ["consultar", "rep_fuente"]);
    return acceso ? { data: fuente } : { data: null, error: "MCP_REP_ORIGEN" };
  }, async ruta => {
    assert(acceso);
    return new Blob([ruta === factura.factura_xml_backup_path ? xml : repXml.replace("2026-08-14", "2026-08-26")]);
  }, () => { consultado = true; return satPruebas(); });
  const req = request("tools/call", { name: "lc_previsualizar_sustitucion_rep", arguments: base });
  const respuesta = await mcp(req, invoke, dominio, oauth
    ? { write: false, profileId: id, challenge: "Bearer", tools: t => t } : undefined);
  const { result } = await respuesta.json();
  assert(result.isError);
  assertEquals(consultado, false);
  for (const privado of [".xml", "facturapi_rep_id", "versionBanco", "rfc_cliente", "revision", "xmlFactura"]) {
    assert(!JSON.stringify(result).includes(privado), privado);
  }
  return result.structuredContent;
}

for (const oauth of [true, false]) {
  Deno.test("P26 · fechas cotejadas sin preparar y P3 · sin acceso a otras cuentas · OAuth " + oauth, async () => {
    const xml = facturaXml.replace("2026-08-01", "2026-08-24");
    for (const registro of ["2026-08-21", null]) {
      const r = await cotejarFechas(registro, oauth, xml);
      assertEquals(r.error, "MCP_REP_FECHA_FACTURA");
      assertEquals(r.diagnostico.fechas, { registro, xml: "2026-08-24", cobro: "2026-08-26" });
      assertEquals(r.cobro, dominio + "/facturacion/" + pago.factura_id + "?tab=cobros#cobro-" + pago.id);
    }
    const otra = await cotejarFechas("2026-08-21", oauth, xml.replace(factura.uuid_fiscal, cuenta));
    assertEquals([otra.error, otra.diagnostico.fechas, otra.cobro], ["MCP_REP_IDENTIDAD", undefined, undefined]);
    const p3 = await cotejarFechas("2026-08-10", oauth, xml, false);
    assertEquals(p3.diagnostico, { codigo: "REP_ORIGEN", accion: "Revisar cobro" });
    assertEquals([p3.cobro, p3.pago, p3.movimiento, p3.documento], [undefined, undefined, undefined, undefined]);
  });
}

Deno.test("el navegador y MCP rechazan registros anteriores, manuales o sin publicación comprobada", async () => {
  const t = prueba();
  for (const cambio of [{ fuente: "banxico_sie" }, { origen: "manual" }, { fecha: "2026-08-13" },
    { fecha_publicacion_usd: pago.fecha_pago }, { fecha_publicacion_usd: null },
    { fecha_publicacion_usd: "2026-08-06" }, { usd_mxn: 1 }]) {
    t.raw.dof = { ...datos.dof, ...cambio };
    assertEquals((await t.vista()).error, "MCP_REP_TASA");
    await assertRejects(() => calcularFiscalRep(pago, factura, "pac", t.raw, { descargar: leer }), Error, "REP_TASA");
  }
  assertEquals(t.solicitudes, []);
});

Deno.test("pago del 20 de agosto usa la publicación del 19 y cambia la revisión si cambia la tasa", async () => {
  const dia = "2026-08-20";
  const p = { ...pago, fecha_pago: dia };
  const dof = { ...datos.dof, fecha: dia, fecha_publicacion_usd: "2026-08-19", usd_mxn: 17.0638 };
  const raw = { ...datos, pago: p, dof };
  const descargar = (ruta: string) => ruta === pago.rep_xml_backup_path
    ? Promise.resolve(new Blob([repXml.replaceAll(pago.fecha_pago, dia)])) : leer(ruta);
  const verMcp = conRep(() => Promise.resolve({ data: raw }), descargar, satPruebas);
  const web = await calcularFiscalRep(p, factura, "pac", raw, { descargar });
  const mcp = (await verMcp("hash", "consultar", ver)).data;
  assertEquals([web.fiscal.calculo.tipoCambio, web.fiscal.calculo.fuente], [17.0638, "DOF · 2026-08-19"]);
  assertEquals(mcp?.fiscal, publicarVistaRep(web.propuesta.vista).fiscal);
  raw.dof.usd_mxn = 17.1234;
  assertNotEquals((await verMcp("hash", "consultar", ver)).data?.revision, mcp?.revision);
});
