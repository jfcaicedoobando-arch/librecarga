import { randomUUID, randomInt } from "node:crypto";
import { fixture } from "../local-fixtures.mjs";

const uuid = () => randomUUID().toUpperCase();
const attrs = 'xmlns:cfdi="http://www.sat.gob.mx/cfd/4" Version="4.0" LugarExpedicion="06000"';
const emisor = `<cfdi:Emisor Rfc="${fixture.rfc}" RegimenFiscal="601"/>`;
const receptor = '<cfdi:Receptor Rfc="BBB010101BBB" Nombre="PRUEBA" RegimenFiscalReceptor="601" DomicilioFiscalReceptor="06400"';
const timbre = id => `<tfd:TimbreFiscalDigital xmlns:tfd="http://www.sat.gob.mx/TimbreFiscalDigital" UUID="${id}"/>`;
function iva(nivel, tasas) {
  const ns = nivel ? "p" : "cfdi";
  if (!tasas.length) return "";
  const items = tasas.map(([tasa,base,impuesto]) =>
    `<${ns}:Traslado${nivel} Base${nivel}="${base}" Impuesto${nivel}="002" TipoFactor${nivel}="Tasa"
       TasaOCuota${nivel}="${tasa.toFixed(6)}" Importe${nivel}="${impuesto}"/>`).join("");
  return `<${ns}:Impuestos${nivel}><${ns}:Traslados${nivel}>${items}</${ns}:Traslados${nivel}></${ns}:Impuestos${nivel}>`;
}
function factura(c) {
  const conceptos = c.tasas.map(([,base],i) =>
    `<cfdi:Concepto ObjetoImp="02" Importe="${base}" Cantidad="1" ValorUnitario="${base}">
     ${iva("",[c.tasas[i]])}</cfdi:Concepto>`).join("");
  return `<cfdi:Comprobante ${attrs} TipoDeComprobante="I" MetodoPago="PPD" Fecha="${c.fecha}T08:00:00"
      Moneda="USD" TipoCambio="18" SubTotal="${c.subtotal}" Total="${c.monto}">
    ${emisor}${receptor} UsoCFDI="G03"/>
    <cfdi:Conceptos>${conceptos}</cfdi:Conceptos>
    ${iva("",c.tasas).replace("<cfdi:Impuestos>",`<cfdi:Impuestos TotalImpuestosTrasladados="${c.iva}">`)}
    <cfdi:Complemento>${timbre(c.cfdi)}</cfdi:Complemento>
  </cfdi:Comprobante>`;
}
function rep(c, nuevo) {
  const cambio = nuevo || c.modo === "igual" ? 17 : 1;
  const grupos = nuevo || ["igual","tasa"].includes(c.modo) ? c.tasas :
    c.modo === "mixto" ? [[.16,186.2069,29.7931]] : [];
  const totales = grupos.map(([tasa,base,impuesto]) =>
    `TotalTrasladosBaseIVA${100*tasa}="${base*cambio}" TotalTrasladosImpuestoIVA${tasa*100}="${impuesto*cambio}"`).join(" ");
  return `<cfdi:Comprobante ${attrs} TipoDeComprobante="P" Moneda="XXX" SubTotal="0" Total="0" Folio="${c.folio+Number(nuevo)}" Serie="P">
    ${nuevo ? `<cfdi:CfdiRelacionados TipoRelacion="04"><cfdi:CfdiRelacionado UUID="${c.original}"/></cfdi:CfdiRelacionados>` : ""}
    ${emisor}${receptor} UsoCFDI="CP01"/>
    <cfdi:Conceptos><cfdi:Concepto Cantidad="1" Importe="0" ValorUnitario="0"/></cfdi:Conceptos>
    <cfdi:Complemento><p:Pagos xmlns:p="http://www.sat.gob.mx/Pagos20" Version="2.0">
      <p:Totales MontoTotalPagos="${c.monto*cambio}" ${totales}/>
      <p:Pago FechaPago="${c.fecha}T12:00:00" FormaDePagoP="03" MonedaP="USD" TipoCambioP="${cambio}" Monto="${c.monto}">
        <p:DoctoRelacionado IdDocumento="${c.cfdi}" MonedaDR="USD" ObjetoImpDR="${grupos.length?"02":"01"}" EquivalenciaDR="1"
          NumParcialidad="1" ImpSaldoAnt="${c.monto}" ImpPagado="${c.monto}" ImpSaldoInsoluto="0">
          ${iva("DR",grupos)}</p:DoctoRelacionado>
          ${iva("P",grupos)}
      </p:Pago>
    </p:Pagos>${timbre(nuevo?c.nuevo:c.original)}</cfdi:Complemento>
  </cfdi:Comprobante>`;
}
export function caso(modo,fecha) {
  const tasa = modo === "tasa", mixto = modo === "mixto";
  const c = {
    modo, fecha, original: uuid(), nuevo: uuid(), cfdi: uuid(), factura: randomUUID(), pago: randomUUID(),
    banco: randomUUID(), movimiento: randomUUID(), cliente: randomUUID(), linea: randomUUID(), folio: randomInt(1000,99999999),
    proveedor: "sim-" + randomUUID(), reemplazo: "sust-" + randomUUID(),
    subtotal: mixto ? 200 : 100, iva: tasa ? 0 : 16, monto: tasa ? 100 : mixto ? 216 : 116,
    tasas: tasa ? [[0,100,0]] : mixto ? [[.16,100,16],[0,100,0]] : [[.16,100,16]],
  };
  return { ...c, xmlFactura: factura(c), xmlOriginal: rep(c,false), xmlNuevo: rep(c,true) };
}
