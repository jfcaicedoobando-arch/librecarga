import { strict as assert } from "node:assert";
import { test } from "node:test";
import { conExpediente } from "./ag19Archivo.ts";
import { type Archivo, comprobarOriginal, huellaXml, localizar } from "../_shared/ag19Boveda.ts";

const ctx = { org: "00000000-0000-0000-0000-000000000001", actor: crypto.randomUUID(), rfcCliente: "BBB010101BB1" };
const s = { uuid: crypto.randomUUID(), referencia: crypto.randomUUID(), cliente: crypto.randomUUID() };
const emisor = "AAA010101AAA";
const company = "empresa-de-prueba";
const xml = '<cfdi:Comprobante Version="4.0" TipoDeComprobante="I" Folio="937" Fecha="2026-06-19T11:34:56" Total="5470">' +
  '<cfdi:Emisor Rfc="' + emisor + '"/><cfdi:Receptor Rfc="' + ctx.rfcCliente + '"/>' +
  '<cfdi:Complemento><tfd:TimbreFiscalDigital UUID="' + s.uuid + '"/></cfdi:Complemento></cfdi:Comprobante>';
const original = async () => ({
  org: ctx.org, company, uuid: s.uuid, emisor, receptor: ctx.rfcCliente, folio: "937",
  fecha: "2026-06-19", huella: await huellaXml(new TextEncoder().encode(xml)), xml,
});
const validar = (d: unknown) => comprobarOriginal(d, ctx, s.uuid, company, emisor);
const action = "archivar_xml_boveda";
const id = crypto.randomUUID();

test("La transferencia coteja organización, emisor, cliente, identidad e integridad", async () => {
  const file = await original();
  assert.equal((await validar(file)).folio, "937");
  for (const bad of [
    { org: crypto.randomUUID() }, { company: "distinta" }, { uuid: crypto.randomUUID() },
    { emisor: ctx.rfcCliente }, { receptor: emisor }, { folio: "950" }, { xml: xml + " " },
    { fecha: "2026-06-20" }, { huella: "a".repeat(64) },
  ]) await assert.rejects(validar({ ...file, ...bad }));
  const alterado = xml.replace(emisor, "CCC010101CC1");
  await assert.rejects(validar({ ...file, xml: alterado, huella: await huellaXml(new TextEncoder().encode(alterado)) }));
});

test("El original manual se reutiliza aunque cambie de nombre y se bloquean otras rutas o archivos divergentes", async () => {
  const file = await validar(await original());
  const row = { id, nombre: "respaldo.xml", archivo: "clientes/" + s.cliente + "/anterior.xml", tamano_bytes: xml.length };
  const download = () => Promise.resolve(new Blob([xml]));
  assert.equal(await localizar([row], s, file, download), id);
  assert.equal(await localizar([], s, file, download), null);
  await assert.rejects(localizar([row], s, file, () => Promise.resolve(new Blob([xml + " "]))));
  await assert.rejects(localizar([row, row], s, file, download));
  await assert.rejects(localizar([{ ...row, archivo: "clientes/otro/anterior.xml" }], s, file, download));
  await assert.rejects(localizar([row], s, file, () => Promise.resolve(null)));
});

test("El acceso se verifica antes del canje y antes del alta. MCP sólo devuelve el acuse documental", async () => {
  let altas = 0, intentos = 0, accesos = 0;
  const archivo: Archivo = {
    canjear: async () => { intentos++; return validar(await original()); },
    buscar: () => Promise.resolve(altas ? id : null),
    guardar: () => { altas++; return Promise.resolve(id); },
  };
  const submit = conExpediente((_digest, op) => {
    assert.equal(op, "ag19_archivo_contexto");
    accesos++;
    return Promise.resolve({ data: ctx });
  }, archivo);
  assert.equal((await submit("", "ag19_archivo_contexto", s)).error, "MCP_ACCESO");
  assert.equal((await submit("", action, { ...s, actor: ctx.actor })).error, "MCP_DATOS");
  assert.equal(intentos, 0);
  for (const estado of ["archivado", "existente"]) {
    const result = await submit("", action, { ...s, referencia: crypto.randomUUID() });
    assert.deepEqual(result.data, { cliente: s.cliente, uuid: s.uuid, documento: id, estado });
  }
  assert.equal(altas, 1);
  assert.equal(accesos, 4);
  const denied = conExpediente(() => Promise.resolve({ data: null, error: "MCP_ACCESO" }), archivo);
  assert.equal((await denied("", action, s)).error, "MCP_ACCESO");
  assert.equal(intentos, 2);
  let primera = true;
  const changed = conExpediente(() => {
    const data = primera ? ctx : { ...ctx, actor: crypto.randomUUID() };
    primera = false;
    return Promise.resolve({ data });
  }, archivo);
  assert.equal((await changed("", action, s)).error, "MCP_ACCESO");
  assert.equal(altas, 1);
});

test("El límite antes de canjear publica la espera y la revalidación conserva la salida de autorización", async () => {
  const data = { error: "MCP_LIMITE", retry_after: 25 };
  for (const limitarEn of [1, 2]) {
    let accesos = 0, canjes = 0;
    const archivo: Archivo = {
      canjear: async () => { canjes++; return validar(await original()); },
      buscar: async () => null,
      guardar: async () => { throw new Error("No debe intentarse archivar"); },
    };
    const archivar = conExpediente(async () => ({ data: ++accesos === limitarEn ? data : ctx }), archivo);
    const respuesta = await archivar("hash", action, s);
    assert.deepEqual(respuesta, limitarEn === 1 ? { data: null, ...data } : { data: null, error: "MCP_ACCESO" });
    assert.equal(canjes, limitarEn - 1);
  }
});
