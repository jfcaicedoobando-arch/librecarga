import { assert, assertEquals, assertThrows } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { prepararSustitucion, revisionSustitucion, validarSustituto } from "./documentoSustituto.ts";
import { factura, fuente, nuevo, original, pago } from "./repSustitucion.fixture.ts";
import { evidenciaUsd, facturaUsd, facturaXml, pagoUsd, repXml, sustitutoXml } from "./repFiscal.fixture.ts";

const remoto = { id: "pac-nuevo", uuid: nuevo, external_id: "SUST:1", livemode: false, type: "P", status: "valid",
  total: 0, organization: "pac", folio_number: 22, series: "P" };
const proponer = (rep = repXml, xmlFactura = facturaXml, monto = 116, extra: Partial<typeof evidenciaUsd> = {}) =>
  prepararSustitucion({ ...pagoUsd, monto, monto_aplicado_factura: monto }, facturaUsd, rep, "pac",
    { ...evidenciaUsd, xmlFactura, ...extra });
const sinIva = facturaXml.replace('Total="116"', 'Total="100"')
  .replace(/<cfdi:Impuestos[\s\S]*?<\/cfdi:Impuestos>/g, "").replace('ObjetoImp="02"', 'ObjetoImp="01"');
const yaCorrecto = sustitutoXml.replace(nuevo, original).replace(/<cfdi:CfdiRelacionados.*CfdiRelacionados>/, "");
const originalIva = yaCorrecto.replace('TipoCambioP="17"', 'TipoCambioP="1"').replace("1972", "116")
  .replace("1700", "100").replace("272", "16");
const invalida = (dato: string, error: string) => assertThrows(() => proponer(repXml, dato), Error, error);

Deno.test("01 · USD100 con paridad 1 aplica USD100 y se valúa a 1700 pesos", () => {
  const sinCambio = repXml.replaceAll('"116"', '"100"');
  const { payload, vista } = proponer(sinCambio, sinIva, 100);
  const movimiento = payload.complements[0].data[0];
  assertEquals([vista.equivalencia, vista.recibido, vista.saldo, vista.fiscal?.totalMxn], [1, 100, 0, 1700]);
  assertEquals([movimiento.exchange, movimiento.related_documents[0].exchange], [17, undefined]);
  assertEquals(vista.fiscal?.diferencias, ["tipoCambio", "totales"]);
  assertEquals(proponer(originalIva).vista.fiscal?.diferencias, ["tipoCambio", "totales"]);
});

Deno.test("02 · IVA omitido y conversión se sustituyen juntos usando la factura", () => {
  const propuesta = proponer();
  assertEquals(propuesta.payload.related_documents, [{ relationship: "04", documents: [original] }]);
  assertEquals(propuesta.vista.fiscal, { tipoCambioAnterior: 1, tipoCambio: 17, fuente: "DOF", fecha: pagoUsd.fecha_pago,
    ivaAnterior: 0, iva: 16, totalMxnAnterior: 116, totalMxn: 1972, ivaMxn: 272,
    diferencias: ["tipoCambio", "iva", "totales"], grupos: [{ factor: "Tasa", tasa: 0.16, base: 100, importe: 16 }],
    conciliado: true, versionBanco: evidenciaUsd.versionBanco });
  assertEquals(validarSustituto(propuesta, "SUST:1", remoto, sustitutoXml), nuevo);
  const descontada = facturaXml.replace('SubTotal="100"', 'SubTotal="110" Descuento="10"')
    .replace('Importe="100"', 'Importe="110" Descuento="10"');
  assertEquals(proponer(repXml, descontada).vista.fiscal, propuesta.vista.fiscal);
});

function otraTasa(traslado: string) {
  const extra = '<cfdi:Concepto ObjetoImp="02" Importe="100"><cfdi:Impuestos><cfdi:Traslados>' +
    traslado + "</cfdi:Traslados></cfdi:Impuestos></cfdi:Concepto>";
  return facturaXml.replace('SubTotal="100" Total="116"', 'SubTotal="200" Total="216"')
    .replace("</cfdi:Conceptos>", extra + "</cfdi:Conceptos>")
    .replace("</cfdi:Traslados></cfdi:Impuestos>\n  <cfdi:Complemento>", traslado + "</cfdi:Traslados></cfdi:Impuestos>\n  <cfdi:Complemento>");
}

Deno.test("03 · no aplica 16 % a la parte que tiene tasa cero", () => {
  const dos = otraTasa('<cfdi:Traslado Base="100" Impuesto="002" TipoFactor="Tasa" TasaOCuota="0" Importe="0"/>');
  const inflado = originalIva.replaceAll('"116"', '"216"').replaceAll('"100"', '"216"').replaceAll('"16"', '"34.56"');
  const { fiscal } = proponer(inflado, dos, 216).vista;
  assertEquals([fiscal?.ivaAnterior, fiscal?.iva, fiscal?.ivaMxn], [34.56, 16, 272]);
  assertEquals(fiscal?.grupos.map(g => [g.base, g.tasa]), [[100, 0], [100, 0.16]]);
});

Deno.test("04 · exento no se representa como tasa 0, no objeto no traslada, retenciones exigen revisión", () => {
  const dos = otraTasa('<cfdi:Traslado Base="100" Impuesto="002" TipoFactor="Exento"/>');
  const { fiscal } = proponer(repXml.replaceAll('"116"', '"216"'), dos, 216).vista;
  assertEquals(fiscal?.grupos.map(g => g.factor), ["Exento", "Tasa"]);
  assertEquals(proponer(repXml.replaceAll('"116"', '"100"'), sinIva, 100).esperado.documento.objeto_impuesto, "01");
  invalida(facturaXml.replace("</cfdi:Concepto>", "<cfdi:Retencion/></cfdi:Concepto>"), "REP_RETENCIONES");
  invalida(facturaXml.replace('Impuesto="002"', 'Impuesto="003"'), "REP_PERFIL");
  invalida(facturaXml.replace('Base="100"', 'Base="95"'), "REP_IMPUESTOS");
  invalida(facturaXml.replace('TotalImpuestosTrasladados="16"', 'TotalImpuestosTrasladados="17"'), "REP_IMPUESTOS");
});

Deno.test("05 · NC y pagos anteriores se descuentan una sola vez, con residuo al liquidar", () => {
  const abono = repXml.replaceAll('"116"', '"56"').replace('NumParcialidad="1"', 'NumParcialidad="2"');
  const corte = { notasCredito: 20, pagosPrevios: 40, numeroPagosPrevios: 1 };
  const { fiscal, parcialidad, saldo } = proponer(abono, facturaXml, 56, corte).vista;
  assertEquals([parcialidad, saldo, fiscal?.totalMxn], [2, 0, 952]);
  assertEquals(fiscal?.grupos, [{ factor: "Tasa", tasa: 0.16, base: 48.275862, importe: 7.724138 }]);
  for (const extra of [{ notasCredito: 19 }, { pagosPrevios: 96 }, { numeroPagosPrevios: 2 }]) {
    assertThrows(() => proponer(abono, facturaXml, 56, { ...corte, ...extra }), Error, "REP_PARCIALIDAD");
  }
});

Deno.test("Retenciones y repartos históricos sin desglose no se trasladan como si fueran IVA", () => {
  const retenido = facturaXml.replace('TotalImpuestosTrasladados="16"', 'TotalImpuestosTrasladados="16" TotalImpuestosRetenidos="1.25"')
    .replace("</cfdi:Traslados>", '</cfdi:Traslados><cfdi:Retenciones><cfdi:Retencion Impuesto="001" Base="100" TipoFactor="Tasa" TasaOCuota="0.012500" Importe="1.25"/></cfdi:Retenciones>');
  invalida(retenido, "REP_RETENCIONES");
  assertThrows(() => proponer(repXml.replace("<p:Totales ", '<p:Totales TotalRetencionesIVA="4" ')), Error, "REP_RETENCIONES");
  const dos = otraTasa('<cfdi:Traslado Base="100" Impuesto="002" TipoFactor="Tasa" TasaOCuota="0" Importe="0"/>');
  const parcial = repXml.replace('NumParcialidad="1"', 'NumParcialidad="2"');
  assertThrows(() => proponer(parcial, dos, 116, { pagosPrevios: 100, numeroPagosPrevios: 1 }), Error, "REP_REPARTO");
  assertThrows(() => proponer(repXml, dos, 116, { notasCredito: 100 }), Error, "REP_REPARTO");
  assertThrows(() => prepararSustitucion({ ...pagoUsd, monto_aplicado_factura: 116.0001 },
    facturaUsd, repXml, "pac", evidenciaUsd), Error, "REP_PARCIALIDAD");
});

Deno.test("CFDI 4.0 y Pagos 2.0 · prefijo pago20, declaración XML, ceros de precisión y dos líneas de la misma tasa", () => {
  const prefijo = (xml: string) => '<?xml version="1.0" encoding="UTF-8"?>\n' +
    xml.replaceAll("<p:", "<pago20:").replaceAll("</p:", "</pago20:").replace("xmlns:p=", "xmlns:pago20=");
  const factura = facturaXml.replace(/<cfdi:Concepto\s[\s\S]*?<\/cfdi:Concepto>/,
    linea => linea.replaceAll('"100"', '"50.000000"').replace('"16"', '"8.000000"').repeat(2))
    .replace('TotalImpuestosTrasladados="16"', 'TotalImpuestosTrasladados="16.00" TotalImpuestosRetenidos="0.00"');
  const p = proponer(prefijo(repXml), prefijo(factura));
  assertEquals(p.vista.fiscal?.grupos.length, 1);
  const xml = prefijo(sustitutoXml).replaceAll('"100"', '"100.000000"').replaceAll('"16"', '"16.000000"')
    .replace('TipoCambioP="17"', 'TipoCambioP="17.000000"').replace('MontoTotalPagos="1972"', 'MontoTotalPagos="1972.00"');
  assertEquals(validarSustituto(p, "SUST:1", remoto, xml), nuevo);
});

Deno.test("06 · la sustitución por importe cruzado mantiene el contrato y la huella v1", async () => {
  const vieja = prepararSustitucion(pago, factura, fuente, "pac");
  assertEquals([vieja.vista.anterior, vieja.vista.recibido, vieja.vista.parcialidad], [23144.70, 23141.03, 1]);
  assert(!("huellas" in vieja) && !("fiscal" in vieja.vista));
  // Revisión generada con el motor anterior a la migración fiscal.
  assertEquals(await revisionSustitucion(pago, "pac", vieja), "0d4875ec20ca5ed172d8b7d0402b04a966d08438aa772f9a4fa58fe7576600f9");
});

Deno.test("07 · separa sin cambios, sin conciliación y evidencia incompleta", () => {
  assertEquals(proponer(yaCorrecto).vista.fiscal?.diferencias, []);
  assertEquals(proponer(yaCorrecto.replace("1972", "1971.99")).vista.fiscal?.diferencias, ["totales"]);
  assertEquals(proponer(repXml, facturaXml, 116, { conciliado: false }).vista.fiscal?.conciliado, false);
  invalida("", "REP_XML");
  for (const datos of [{ tipoCambio: 1 }, { tipoCambio: NaN }, { fuente: " " }]) {
    assertThrows(() => proponer(repXml, facturaXml, 116, datos), Error, "REP_TASA");
  }
  assertThrows(() => proponer(repXml, facturaXml, 116, { fecha: "2026-07-07" }), Error, "REP_FECHA");
  assertThrows(() => proponer(repXml.replace("2026-08-14", "2026-07-07")), Error, "REP_FECHA");
  assertThrows(() => proponer(repXml, facturaXml, 116, { versionBanco: "" }), Error, "REP_BANCO");
});

Deno.test("16 · cotejo estricto de origen y de XML sustituto contra lo aprobado", () => {
  invalida(facturaXml.replace("AAA010101AAA", "OTRO"), "REP_IDENTIDAD");
  invalida(facturaXml.replace(factura.uuid_fiscal, nuevo), "REP_IDENTIDAD");
  invalida(facturaXml.replace("PPD", "PUE"), "REP_IDENTIDAD");
  assertThrows(() => prepararSustitucion(pagoUsd, facturaUsd, repXml, "pac", { ...evidenciaUsd, totalFactura: 117 }), Error, "REP_IDENTIDAD");
  assertThrows(() => prepararSustitucion(pagoUsd, facturaUsd, repXml, "pac", { ...evidenciaUsd, fechaFactura: "2026-07-01" }), Error, "REP_FECHA_FACTURA");
  const propuesta = proponer();
  for (const mal of [sustitutoXml.replace(original, nuevo), sustitutoXml.replace('TipoRelacion="04"', 'TipoRelacion="01"'),
    sustitutoXml.replace('TipoCambioP="17"', 'TipoCambioP="1"'), sustitutoXml.replace('ImporteDR="16"', 'ImporteDR="15.999"'),
    sustitutoXml.replace("1972", "1971.99"), sustitutoXml.replace("272", "271.99"), sustitutoXml.replace("BBB010101BBB", "OTRO")]) {
    assertThrows(() => validarSustituto(propuesta, "SUST:1", remoto, mal));
  }
  assertThrows(() => validarSustituto(propuesta, "SUST:1", { ...remoto, livemode: true }, sustitutoXml));
});

Deno.test("Flete liquidado al 100 % · conserva la base a 0 %, seis decimales de IVA y redondeo por grupo en MXN", () => {
  const dos = otraTasa('<cfdi:Traslado Base="100" Impuesto="002" TipoFactor="Tasa" TasaOCuota="0" Importe="0"/>')
    .replace('SubTotal="200" Total="216"', 'SubTotal="223.45" Total="243.20"')
    .replace('Importe="100"', 'Importe="123.45"').replace('ValorUnitario="100"', 'ValorUnitario="123.45"')
    .replaceAll('Base="100" Impuesto="002" TipoFactor="Tasa" TasaOCuota="0.160000"', 'Base="123.45" Impuesto="002" TipoFactor="Tasa" TasaOCuota="0.160000"')
    .replaceAll('"16"', '"19.75"').replace('Importe="19.75"', 'Importe="19.752000"');
  const anterior = repXml.replaceAll('"116"', '"243.20"');
  const propuesta = proponer(anterior, dos, 243.20, { tipoCambio: 17.0627 });
  const fiscal = propuesta.vista.fiscal;
  assertEquals([fiscal?.iva, fiscal?.totalMxn, fiscal?.ivaMxn], [19.752, 4149.65, 337.02]);
  const xml = sustitutoXml.replaceAll('"116"', '"243.20"').replaceAll('"100"', '"123.45"')
    .replaceAll('"16"', '"19.752000"').replace('"17"', '"17.0627"')
    .replace("1972", "4149.65").replace("1700", "2106.39")
    .replace('"272"', '"337.02" TotalTrasladosBaseIVA0="1706.27" TotalTrasladosImpuestoIVA0="0"')
    .replace("</p:TrasladosDR>", '<p:TrasladoDR BaseDR="100" ImpuestoDR="002" TipoFactorDR="Tasa" TasaOCuotaDR="0" ImporteDR="0"/></p:TrasladosDR>')
    .replace("</p:TrasladosP>", '<p:TrasladoP BaseP="100" ImpuestoP="002" TipoFactorP="Tasa" TasaOCuotaP="0" ImporteP="0"/></p:TrasladosP>');
  assertEquals(validarSustituto(propuesta, "SUST:1", remoto, xml), nuevo);
  assertThrows(() => validarSustituto(propuesta, "SUST:1", remoto, xml.replace("4149.65", "4149.68")), Error, "REP_TOTALES");
  assertThrows(() => validarSustituto(propuesta, "SUST:1", remoto, xml.replace("337.02", "336.99")), Error, "REP_IMPUESTOS");
});

Deno.test("La huella v2 tolera el orden JSONB pero cambia con cualquier XML y versión del abono", async () => {
  const propuesta = proponer();
  const firma = (p: typeof propuesta) => revisionSustitucion(pagoUsd, "pac", p);
  const revision = await firma(propuesta);
  assertEquals(await firma({ vista: propuesta.vista, huellas: propuesta.huellas, esperado: propuesta.esperado, payload: propuesta.payload }), revision);
  assert(await firma(proponer(repXml + "\n")) !== revision);
  assert(await firma(proponer(repXml, facturaXml + "\n")) !== revision);
  assert(await firma(proponer(repXml, facturaXml, 116, { versionBanco: "b".repeat(64) })) !== revision);
  assert(!JSON.stringify(propuesta).includes("<cfdi:"));
});
