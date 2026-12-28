import { assert, assertEquals, assertNotEquals, assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { pagoUsd, facturaUsd, facturaXml, repXml } from "../_shared/repFiscal.fixture.ts";
import { original } from "../_shared/repSustitucion.fixture.ts";
import { calcularFiscalRep } from "../_shared/fuenteFiscalRep.ts";
import { cuenta, id } from "./handler.fixture.ts";
import { conRep } from "./rep.ts";

const pago = { ...pagoUsd, id, organization_id: cuenta, factura_id: facturaUsd.uuid_fiscal,
  rep_xml_backup_path: cuenta + "/rep/" + original + ".xml" };
const factura = { ...facturaUsd, cliente_id: id, fecha_emision: "2026-08-01", total: 116,
  factura_xml_backup_path: cuenta + "/emitidas/" + facturaUsd.uuid_fiscal + ".xml" };
const datos = { pago, factura, emisor: "pac", conciliado: true, fechaDisputada: false, versionBanco: "a".repeat(64),
  versionFuente: "b".repeat(64), movimiento: id, abono: 116, dof: { fecha: "2026-08-13", usd_mxn: 17 },
  pagosPrevios: 0, numeroPagosPrevios: 0, notasCredito: 0 };
const leer = async (ruta: string) => ruta === factura.factura_xml_backup_path ? new Blob([facturaXml])
  : ruta === pago.rep_xml_backup_path ? new Blob([repXml]) : null;
const base = { cuenta, original: original.toLowerCase() };
const ver = { ...base, vista: "rep_previa" };
const accion = { ...base, accion: "proponer_rep", clave: id };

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
  }, leer);
  return { raw, solicitudes, vista: () => invocar("hash", "consultar", ver),
    proponer: (revision: unknown) => invocar("hash", "preparar", { ...accion, revision }) };
}

Deno.test("MCP y navegador usan la misma revisión privada, aun cuando coincide el importe", async () => {
  const t = prueba();
  const r = await t.vista();
  assert(r.data);
  assertEquals([r.data.diferenciaRepMenosCobro, r.data.puedePreparar], [0, true]);
  for (const privado of ["versionBanco", "huellas", "versionFuente", "respaldo", "xmlFactura", "rfc_cliente", ".xml"]) {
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
