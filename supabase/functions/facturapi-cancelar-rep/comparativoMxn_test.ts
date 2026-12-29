import { assert, assertEquals, assertRejects, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { prepararSustitucion, revisionSustitucion } from "../_shared/documentoSustituto.ts";
import { factura, fuente, nuevo, pago, xml } from "../_shared/repSustitucion.fixture.ts";
import { facturaXml } from "../_shared/repFiscal.fixture.ts";
import { compararMxn } from "../_shared/sustitucionRep/comparativoMxn.ts";
import { revisionPendiente } from "../_shared/sustitucionRep/revisionPendiente.ts";
import { sustituirRep } from "../_shared/sustitucionRep/sustitucion.ts";

const original = fuente.replace('ImpuestoIVA16="3191.86"', 'ImpuestoIVA16="3192.36"');
const propuesta = prepararSustitucion(pago, factura, original, "pac");
const ruta = pago.organization_id + "/emitidas/" + factura.uuid_fiscal + ".xml";
const comprobante = facturaXml.replace("AAA010101AAA", "GODE561231GR8").replace("BBB010101BBB", factura.rfc_cliente)
  .replaceAll('"100"', '"1169.35"').replace('Total="116"', 'Total="1356.45"')
  .replaceAll('"16"', '"187.10"').replace('Importe="187.10"', 'Importe="187.096000"');
const perfil = { facturapi_org_id: "pac", rfc: "GODE561231GR8", razon_social: "EJEMPLO",
  regimen_fiscal: "626", codigo_postal: "06100" };
const sdk = { apiKey: "simulada", ambiente: "sandbox", facturapiOrgId: "pac" };
const datos = { propuesta, org: pago.organization_id, ruta, xml: original, sdk,
  consultarPerfil: async () => perfil,
  descargar: async (r: string) => r === ruta ? new Blob([comprobante]) : null };

Deno.test("MXN/USD contrasta XML, CP y redondeo por parcialidad sin alterar revisión ni payload", async () => {
  const copia = structuredClone(propuesta);
  const revision = await revisionSustitucion(pago, "pac", propuesta);
  const c = await compararMxn(datos);
  assertEquals(c, {
    factura: { total: 1356.45, iva: 187.10, cp: "06000" },
    cpOriginal: "06000", cpVigente: "06100",
    original: { ivaMxn: 3192.36, ivaUsd: 187.096, equivalencia: 0.0586073716 },
    estimacion: { base: 1169.35, tasa: 0.16, ivaUsd: 187.096, antes: "3191.856792", ivaMxn: 3191.86 },
  });
  assertEquals(propuesta, copia);
  assertEquals(await revisionSustitucion(pago, "pac", propuesta), revision);
  assert(!JSON.stringify(c).includes(sdk.apiKey));
});

Deno.test("CP no disponible cuando difieren la organización, el emisor, el ambiente o el régimen", async () => {
  for (const cambio of [{ facturapi_org_id: "ajena" }, { rfc: "otro" }, { regimen_fiscal: "601" }, { codigo_postal: "" }]) {
    const c = await compararMxn({ ...datos, consultarPerfil: async () => ({ ...perfil, ...cambio }) });
    assertEquals(c?.cpVigente, null);
  }
  let consultas = 0;
  const consultarPerfil = async () => { consultas++; throw new Error("Sin red"); };
  assertEquals((await compararMxn({ ...datos, sdk: { ...sdk, ambiente: "live" }, consultarPerfil }))?.cpVigente, null);
  assertEquals(consultas, 0);
  assertEquals((await compararMxn({ ...datos, consultarPerfil }))?.cpVigente, null);
  assertEquals(consultas, 1);
});

Deno.test("Factura ajena o sin respaldo y desglose ausente no se muestran como importes cero", async () => {
  let descargas = 0;
  const descargar = async () => { descargas++; return new Blob([comprobante]); };
  for (const r of [null, "otra/emitidas/" + factura.uuid_fiscal + ".xml", pago.rep_xml_backup_path]) {
    assertEquals((await compararMxn({ ...datos, ruta: r, descargar }))?.factura, null);
  }
  const sinUuid = structuredClone(propuesta);
  sinUuid.vista.factura = "SIN-TIMBRE";
  assertEquals((await compararMxn({ ...datos, propuesta: sinUuid, ruta: "org/emitidas/SIN-TIMBRE.xml", descargar }))?.factura, null);
  assertEquals(descargas, 0);
  for (const doc of ["", comprobante.replace(factura.uuid_fiscal, nuevo), comprobante.replace("GODE561231GR8", "OTRO"),
    comprobante.replace(factura.rfc_cliente, "OTRO"), comprobante.replace("1356.45", "1356.46")]) {
    assertEquals((await compararMxn({ ...datos, descargar: async () => new Blob([doc]) }))?.factura, null);
  }
  const sinImpuestos = structuredClone(propuesta);
  sinImpuestos.esperado.documento.impuestos = [];
  const nulo = await compararMxn({ ...datos, propuesta: sinImpuestos, xml: original.replace("ImporteDR", "SinImporte") });
  assertEquals([nulo?.original, nulo?.estimacion], [null, null]);
});

Deno.test("El comparativo MXN no llama al proveedor ni lee XML para otra combinación de monedas", async () => {
  const otra = structuredClone(propuesta);
  otra.vista.moneda = "USD";
  let accesos = 0;
  const error = async () => { accesos++; throw new Error("Inesperado"); };
  assertEquals(await compararMxn({ ...datos, propuesta: otra, descargar: error, consultarPerfil: error }), undefined);
  assertEquals(accesos, 0);
});

const remoto = { id: "nuevo", uuid: nuevo, external_id: "SUST:1", livemode: false, type: "P", status: "valid",
  total: 0, organization: "pac", folio_number: 22, series: "P" };

Deno.test("La recuperación identifica el dato pendiente y mantiene el rechazo del cotejo sin filtrar detalles", async () => {
  for (const [doc, pista] of [[xml.replace("06000", "06200"), "CP de expedición"],
    [xml.replace('Monto="23141.03"', 'Monto="23141.02"'), "cobro"], [xml.replace("3191.86", "3191.87"), "IVA"],
    [xml.replace('TipoRelacion="04"', 'TipoRelacion="01"'), "relación 04"]]) {
    const r = revisionPendiente();
    await assertRejects(() => r.cotejar({ propuesta, xml: doc, sdk, claim: "SUST:1", remoto,
      consultarPerfil: async () => perfil }));
    r.pendiente("descuadre_cfdi");
    assertStringIncludes(r.aviso ?? "", pista);
    assert(!r.aviso?.includes("SUST:1"));
  }
  const ok = revisionPendiente();
  assertEquals(await ok.cotejar({ propuesta, xml, sdk, claim: "SUST:1", remoto }), { uuid: nuevo });
  assertEquals(ok.aviso, undefined);
  ok.pendiente("respaldo_xml_pendiente");
  assertStringIncludes(ok.aviso ?? "", "respaldo");
});

Deno.test("La vista entrega solo el comparativo público. Consultar un intento no vuelve a timbrar ni consulta otro perfil", async () => {
  const cobro = { ...pago, rep_xml_backup_path: pago.organization_id + "/rep/" + pago.uuid_rep + ".xml" };
  const revision = await revisionSustitucion(cobro, "pac", propuesta);
  const eventos: string[] = [];
  let abierto = false;
  const db = {
    from: (tabla: string) => ({
      select() { return this; }, eq() { return this; }, is() { return this; }, in() { return this; }, neq() { return this; },
      single: async () => ({ data: tabla === "pagos_factura" ? cobro : { ...factura, factura_xml_backup_path: ruta } }),
      maybeSingle: async () => ({ data: abierto ? { id: "1", fase: "emitiendo", revision } : null }),
    }),
    storage: { from: () => ({ download: async (path: string) => {
      eventos.push(path === ruta ? "factura" : "rep");
      return { data: new Blob([path === ruta ? comprobante : original]) };
    } }) },
  };
  const prohibido = async () => { eventos.push("escritura"); throw new Error("Operación fuera de alcance"); };
  const invoices = { create: prohibido, cancel: prohibido, list: async () => ({ data: [remoto] }), retrieve: async () => remoto };
  const ejecutar = (sustitucion: string) => sustituirRep({
    db: db as unknown as Parameters<typeof sustituirRep>[0]["db"], actor: "actor", id: pago.id, org: pago.organization_id,
    sdk: { ...sdk, ambiente: "sandbox", client: { invoices } }, s: { sustitucion, original: cobro.uuid_rep },
    json: (body, status) => Response.json(body, { status }),
  });
  const previo = globalThis.fetch;
  globalThis.fetch = async (input) => {
    if (String(input).endsWith("/organizations/me")) {
      eventos.push("perfil");
      return Response.json({ id: "pac", legal: { tax_id: perfil.rfc, tax_system: "626", address: { zip: "06100" } } });
    }
    eventos.push("recuperar");
    return new Response(xml.replace('Monto="23141.03"', 'Monto="23141.02"'));
  };
  try {
    const vista = await (await ejecutar("vista")).json();
    assertEquals(vista.vigenciaSat, { original: cobro.uuid_rep, fuente: "SAT", estado: "Pruebas",
      cancelabilidad: null, estatusCancelacion: null, consultadoEl: null });
    assertEquals([vista.fase, vista.revision, vista.comparativoMxn?.cpVigente], ["preparada", revision, "06100"]);
    assertEquals(vista.comparativoMxn.estimacion.ivaMxn, 3191.86);
    assert(!/simulada|xml|tax_id|perfil|GODE|SUST:1|payload/i.test(JSON.stringify(vista)));
    abierto = true;
    const consulta = await (await ejecutar("consultar")).json();
    assertEquals(consulta.vigenciaSat, undefined);
    assertEquals([consulta.fase, consulta.comparativoMxn, consulta.sustituto], ["emitiendo", undefined, null]);
    assertStringIncludes(consulta.pendiente, "cobro");
    assertEquals(eventos, ["rep", "factura", "perfil", "rep", "recuperar"]);
  } finally {
    globalThis.fetch = previo;
  }
});
