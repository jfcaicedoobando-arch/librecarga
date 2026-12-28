import { assertEquals, assertRejects, assertThrows } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { prepararSustitucion, validarSustituto, type Cobro } from "./documentoSustituto.ts";
import { pasoSustitucion, type Intento, type Pasos } from "./pasosSustitucion.ts";

const original = "AA000000-0000-4000-8000-000000000001";
const nuevo = "BB000000-0000-4000-8000-000000000002";
const factura = { uuid_fiscal: "CC000000-0000-4000-8000-000000000003", moneda: "USD",
  rfc_cliente: "EKU9003173C9", cliente_id: "cliente" };
const pago: Cobro = { id: "pago", organization_id: "org", factura_id: "doc", updated_at: "1",
  uuid_rep: original, facturapi_rep_id: "anterior", rep_xml_backup_path: "anterior.xml",
  fecha_pago: "2026-08-14", forma_pago: "03", moneda: "MXN", monto: 23141.03,
  monto_aplicado_factura: 1356.4496, tipo_cambio: 17.06, ambiente: "sandbox" };
const xml = `<cfdi:Comprobante xmlns:cfdi="http://www.sat.gob.mx/cfd/4" Version="4.0" TipoDeComprobante="P" Moneda="XXX"
  SubTotal="0" Total="0" LugarExpedicion="06000" Folio="22" Serie="P">
  <cfdi:CfdiRelacionados TipoRelacion="04"><cfdi:CfdiRelacionado UUID="${original}"/></cfdi:CfdiRelacionados>
  <cfdi:Emisor Rfc="GODE561231GR8" RegimenFiscal="626"/>
  <cfdi:Receptor Rfc="EKU9003173C9" Nombre="CLIENTE PRUEBA" RegimenFiscalReceptor="601" DomicilioFiscalReceptor="06400" UsoCFDI="CP01"/>
  <cfdi:Conceptos><cfdi:Concepto Cantidad="1" Importe="0" ValorUnitario="0"/></cfdi:Conceptos>
  <cfdi:Complemento>
    <pagos:Pagos xmlns:pagos="http://www.sat.gob.mx/Pagos20" Version="2.0">
      <pagos:Totales MontoTotalPagos="23141.03" TotalTrasladosBaseIVA16="19949.10" TotalTrasladosImpuestoIVA16="3191.86"/>
      <pagos:Pago FechaPago="2026-08-14T12:00:00" FormaDePagoP="03" MonedaP="MXN" Monto="23141.03">
        <pagos:DoctoRelacionado IdDocumento="${factura.uuid_fiscal}" MonedaDR="USD" ObjetoImpDR="02"
          EquivalenciaDR="0.0586166649" NumParcialidad="1" ImpSaldoAnt="1356.45" ImpPagado="1356.45" ImpSaldoInsoluto="0.00">
          <pagos:ImpuestosDR><pagos:TrasladosDR><pagos:TrasladoDR ImpuestoDR="002" TipoFactorDR="Tasa" TasaOCuotaDR="0.160000"
              BaseDR="1169.350000" ImporteDR="187.096000"/></pagos:TrasladosDR></pagos:ImpuestosDR>
        </pagos:DoctoRelacionado>
        <pagos:ImpuestosP><pagos:TrasladosP><pagos:TrasladoP ImpuestoP="002" TipoFactorP="Tasa" TasaOCuotaP="0.160000"
            BaseP="19949.10" ImporteP="3191.86"/></pagos:TrasladosP></pagos:ImpuestosP>
      </pagos:Pago>
    </pagos:Pagos>
    <tfd:TimbreFiscalDigital xmlns:tfd="http://www.sat.gob.mx/TimbreFiscalDigital" UUID="${nuevo}"/>
  </cfdi:Complemento>
</cfdi:Comprobante>`;
const fuente = xml.replace(nuevo, original).replaceAll("23141.03", "23144.70").replace("0.0586166649","0.0586073716")
  .replace(/<cfdi:CfdiRelacionados.*CfdiRelacionados>/, "");
const propuesta = prepararSustitucion(pago, factura, fuente, "pac");
const remoto = { id: "proveedor-nuevo", uuid: nuevo, external_id: "SUST:1", livemode: false, type: "P", status: "valid",
  total: 0, organization: "pac", folio_number: 22, series: "P" };

Deno.test("dos monedas: mismo pago, relación 04, DR y XML fiscal verificado al centavo", () => {
  assertEquals(propuesta.payload.related_documents, [{ relationship: "04", documents: [original] }]);
  const [doc] = propuesta.payload.complements[0].data[0].related_documents;
  assertEquals([doc.exchange, doc.amount, doc.installment, doc.uuid], [0.0586166649, 1356.45, 1, factura.uuid_fiscal]);
  assertEquals(validarSustituto(propuesta, "SUST:1", remoto, xml), nuevo);
  for (const mal of [xml.replace(original, nuevo), xml.replace('TipoRelacion="04"', 'TipoRelacion="01"'),
    xml.replace("3191.86", "3191.87"), xml.replace("23141.03", "23144.70"), xml.replace("0.0586166649", "0.0586073716")]) {
    assertThrows(() => validarSustituto(propuesta, "SUST:1", remoto, mal));
  }
  assertThrows(() => validarSustituto(propuesta, "SUST:2", remoto, xml));
  assertThrows(() => prepararSustitucion(pago, { ...factura, uuid_fiscal: nuevo }, fuente, "pac"));
  assertThrows(() => prepararSustitucion(pago, factura, fuente.replace("ImpPagado=", "Faltante="), "pac"));
});

const emitido: Intento = { id: "1", revision: "ok", fase: "emitido", sustituto: nuevo, proveedor_nuevo: remoto.id };
function laboratorio(intento: Intento | null = null) {
  const registro: unknown[] = [];
  const p: Pasos = {
    propuesta, intento, revision: "ok",
    reservar: async () => { registro.push("reserva"); return { ...emitido, fase: "emitiendo", sustituto: null, proveedor_nuevo: null }; },
    avanzar: async (i, fase, campos) => { registro.push(fase); return { ...i, ...campos, fase }; },
    original: async () => ({ status: "valid", cancellation_status: "none" }),
    crear: async (_, clave) => { registro.push(clave); return { tipo: "respuesta", remoto }; },
    comprobar: async () => ({ sustituto: nuevo, proveedor_nuevo: remoto.id }),
    recuperar: async () => remoto,
    vigente: async () => true,
    cancelar: async params => { registro.push(params); },
    acuse: async () => "respaldo.xml",
  };
  return { p, registro };
}
const timbrar = { sustitucion: "timbrar", original, revision: "ok", confirmar: true };
const cancelar = { ...timbrar, sustitucion: "cancelar", sustituto: nuevo };
const consultar = { original, sustitucion: "consultar" };

Deno.test("vista sin escritura y dos autorizaciones sin aceptar revisiones o UUID ajenos", async () => {
  const { p, registro } = laboratorio();
  assertEquals((await pasoSustitucion({ original, sustitucion: "vista" }, p)).fase, "preparada");
  for (const s of [cancelar, { ...timbrar, revision: "otra" }, { ...timbrar, original: nuevo }, { ...timbrar, confirmar: false }]) {
    await assertRejects(() => pasoSustitucion(s, p));
  }
  assertEquals(registro, []);
  assertEquals((await pasoSustitucion(timbrar, p)).fase, "emitido");
  assertEquals(registro, ["reserva", "SUST:1", "emitido"]);
  p.intento = emitido;
  await assertRejects(() => pasoSustitucion(timbrar, p));
  await assertRejects(() => pasoSustitucion({ ...cancelar, sustituto: original }, p));
  assertEquals((await pasoSustitucion(cancelar, p)).fase, "cancelando");
  assertEquals(registro.slice(3), ["cancelando", { motive: "01", substitution: remoto.id }]);
});

Deno.test("resultado incierto recuperable por clave sin otro timbrado, rechazo definitivo libera reserva", async () => {
  const { p, registro } = laboratorio();
  p.crear = async () => ({ tipo: "sin_cfdi", estado: "pendiente", datos: { motivo: "respuesta_incierta" }, httpStatus: 503 });
  assertEquals((await pasoSustitucion(timbrar, p)).fase, "emitiendo");
  p.intento = { ...emitido, fase: "emitiendo" };
  assertEquals((await pasoSustitucion(consultar, p)).fase, "emitido");
  assertEquals(registro, ["reserva", "emitido"]);
  p.intento = null;
  p.crear = async () => ({ tipo: "sin_cfdi", estado: "rechazado", datos: { motivo: "rechazo_facturapi" }, httpStatus: 400 });
  assertEquals((await pasoSustitucion(timbrar, p)).fase, "sin_timbre");
});

Deno.test("rechazo, falta de acuse, relación incorrecta y estado incierto nunca promueven el nuevo REP", async () => {
  const { p, registro } = laboratorio({ ...emitido, fase: "cancelando" });
  await assertRejects(() => pasoSustitucion(cancelar, p));
  p.original = async () => ({ cancellation_status: "pending" });
  assertEquals((await pasoSustitucion(consultar, p)).fase, "cancelando");
  p.original = async () => ({ status: "canceled", cancellation_status: "accepted" });
  assertEquals((await pasoSustitucion(consultar, p)).fase, "cancelando");
  p.original = async () => ({ status: "canceled", cancellation_status: "accepted", cancellation: { motive: "01", substitutionUUID: nuevo } });
  p.acuse = async () => null;
  assertEquals((await pasoSustitucion(consultar, p)).fase, "cancelando");
  p.acuse = async () => "acuse.xml";
  assertEquals((await pasoSustitucion(consultar, p)).fase, "finalizada");
  p.original = async () => ({ cancellation_status: "rejected" });
  assertEquals((await pasoSustitucion(consultar, p)).fase, "rechazada");
  assertEquals(registro, ["finalizada", "rechazada"]);
});
