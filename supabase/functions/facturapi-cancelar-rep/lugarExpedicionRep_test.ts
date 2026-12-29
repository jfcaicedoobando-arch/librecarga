import { assertEquals, assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.120.1";
import { prepararSustitucion, revisionSustitucion } from "../_shared/documentoSustituto.ts";
import { obtenerEvidenciaTimbradoIsr } from "../_shared/evidenciaTimbradoIsr.ts";
import { factura, fuente, nuevo, original, pago, xml } from "../_shared/repSustitucion.fixture.ts";
import { conciliarLugarExpedicion } from "../_shared/sustitucionRep/lugarExpedicionRep.ts";
import { pasoSustitucion, type Intento, type Pasos } from "../_shared/sustitucionRep/pasosSustitucion.ts";

const propuesta = prepararSustitucion(pago, factura, fuente, "pac");
const remoto = { id: "proveedor-nuevo", uuid: nuevo, external_id: "SUST:1", livemode: false, type: "P", status: "valid",
  total: 0, organization: "pac", folio_number: 22, series: "P" };
const sdk = { apiKey: "llave-simulada", ambiente: "sandbox", facturapiOrgId: "pac" };
const perfilPac = { facturapi_org_id: "pac", rfc: "GODE561231GR8", razon_social: "EMISOR PRUEBA",
  regimen_fiscal: "626", codigo_postal: "06100" };
const xmlNuevoCp = xml.replace('LugarExpedicion="06000"', 'LugarExpedicion="06100"');

function proveedor(perfil: Partial<typeof perfilPac> | Error = perfilPac) {
  const llamadas: string[] = [];
  const consultarPerfil = async (llave: string) => {
    llamadas.push(llave);
    if (perfil instanceof Error) throw perfil;
    return { ...perfilPac, ...perfil };
  };
  return { llamadas, consultarPerfil };
}
const cotejar = (documento: string, extra: Partial<Parameters<typeof conciliarLugarExpedicion>[0]> = {}) =>
  conciliarLugarExpedicion({ propuesta, claim: "SUST:1", remoto, xml: documento, sdk, ...extra });

Deno.test("CP idéntico: cotejo normal sin consultar al proveedor", async () => {
  const { llamadas, consultarPerfil } = proveedor(new Error("no debe consultarse"));
  assertEquals(await cotejar(xml, { consultarPerfil }), { uuid: nuevo });
  assertEquals(llamadas, []);
});

Deno.test("CP distinto confirmado por la misma llave: se acepta y la revisión queda intacta", async () => {
  const copia = structuredClone(propuesta);
  const revision = await revisionSustitucion(pago, "pac", propuesta);
  const { llamadas, consultarPerfil } = proveedor();
  assertEquals(await cotejar(xmlNuevoCp, { consultarPerfil }), { uuid: nuevo });
  assertEquals(llamadas, ["llave-simulada"]);
  assertEquals(propuesta, copia);
  assertEquals(propuesta.esperado.perfil.emisor.cp, "06000");
  assertEquals(await revisionSustitucion(pago, "pac", propuesta), revision);
});

Deno.test("CP incorrecto o ausente, otro emisor, régimen, credencial, ambiente o caída del proveedor: rechazo", async () => {
  const perfiles: Array<Partial<typeof perfilPac> | Error> = [
    { codigo_postal: "06000" }, { codigo_postal: "06200" }, { codigo_postal: null as unknown as string },
    { rfc: "XAXX010101000" }, { regimen_fiscal: "601" }, { facturapi_org_id: "otro" }, new Error("proveedor caído"),
  ];
  for (const perfil of perfiles) {
    const { llamadas, consultarPerfil } = proveedor(perfil);
    await assertRejects(() => cotejar(xmlNuevoCp, { consultarPerfil }), Error, "lugar_expedicion");
    assertEquals(llamadas.length, 1);
  }
  for (const llave of [{ ...sdk, ambiente: "live" }, { ...sdk, facturapiOrgId: "otro" }, { ...sdk, facturapiOrgId: null }]) {
    const { llamadas, consultarPerfil } = proveedor();
    await assertRejects(() => cotejar(xmlNuevoCp, { consultarPerfil, sdk: llave }), Error, "lugar_expedicion");
    assertEquals(llamadas, []);
  }
});

Deno.test("XML sin CP válido o con datos fiscales distintos: rechazo aunque el proveedor confirme el CP", async () => {
  for (const mal of [xml.replace(' LugarExpedicion="06000"', ""), xml.replace('"06000"', '"0600"'),
    xml.replace('"06000"', '"0600A"'), xml.replace('LugarExpedicion="06000"', '<!-- LugarExpedicion="06100" -->')]) {
    const { llamadas, consultarPerfil } = proveedor();
    await assertRejects(() => cotejar(mal, { consultarPerfil }), Error, "lugar_expedicion");
    assertEquals(llamadas, []);
  }
  for (const mal of [xmlNuevoCp.replace("3191.86", "3191.87"), xmlNuevoCp.replace('TipoRelacion="04"', 'TipoRelacion="01"'),
    xmlNuevoCp.replace(original, nuevo), xmlNuevoCp.replace("EKU9003173C9", "XAXX010101000"),
    xmlNuevoCp.replace('Rfc="GODE561231GR8"', 'Rfc="XAXX010101000"'), xmlNuevoCp.replace('Folio="22"', 'Folio="23"'),
    xmlNuevoCp.replace("0.0586166649", "0.0586073716")]) {
    await assertRejects(() => cotejar(mal, { consultarPerfil: proveedor().consultarPerfil }));
  }
  await assertRejects(() => cotejar(xmlNuevoCp, { claim: "SUST:2", consultarPerfil: proveedor().consultarPerfil }));
});

function recuperacion(documento: string, perfil?: Partial<typeof perfilPac> | Error) {
  const registro: unknown[] = [];
  const subidas: string[] = [];
  const admin = { storage: { from: () => ({ upload: async (ruta: string) => { subidas.push(ruta); return { error: null }; } }) } };
  const { consultarPerfil } = proveedor(perfil);
  const descarga = (async () => new Response(documento)) as typeof fetch;
  const intento: Intento = { id: "1", revision: "ok", fase: "emitiendo", sustituto: null, proveedor_nuevo: null };
  const p: Pasos = {
    propuesta, intento, revision: "ok",
    reservar: async () => { registro.push("reserva"); return intento; },
    avanzar: async (i, fase, campos) => { registro.push(fase); return { ...i, ...campos, fase }; },
    original: async () => { registro.push("original"); return { status: "valid", cancellation_status: "none" }; },
    crear: async () => { registro.push("crear"); return { tipo: "respuesta", remoto }; },
    recuperar: async () => remoto,
    async comprobar(doc, claim) {
      const evidencia = await obtenerEvidenciaTimbradoIsr({ admin: admin as unknown as SupabaseClient, organizationId: "org",
        claim, remoto: doc, apiKey: sdk.apiKey, ambiente: "sandbox", facturapiOrgId: "pac", tipo: "P", carpeta: "rep",
        conciliar: texto => conciliarLugarExpedicion({ propuesta, claim, remoto: doc, xml: texto, sdk, consultarPerfil }) }, descarga);
      return evidencia.estado === "confirmado" ? { sustituto: doc.uuid, proveedor_nuevo: doc.id } : null;
    },
    vigente: async () => true,
    cancelar: async () => { registro.push("cancelar"); },
    acuse: async () => "acuse.xml",
  };
  return { p, registro, subidas };
}

Deno.test("consulta de un intento emitiendo: pasa a emitido sin crear ni cancelar; sin confirmación sigue emitiendo", async () => {
  const consulta = { original, sustitucion: "consultar" };
  const ok = recuperacion(xmlNuevoCp);
  const resultado = await pasoSustitucion(consulta, ok.p);
  assertEquals([resultado.fase, resultado.sustituto], ["emitido", nuevo]);
  assertEquals(ok.registro, ["emitido"]);
  assertEquals(ok.subidas, ["org/rep/" + nuevo + ".xml"]);

  for (const perfil of [{ codigo_postal: "06000" }, new Error("proveedor caído")]) {
    const mal = recuperacion(xmlNuevoCp, perfil);
    assertEquals((await pasoSustitucion(consulta, mal.p)).fase, "emitiendo");
    assertEquals([mal.registro, mal.subidas], [[], []]);
  }
});
