import { factura, nuevo, original, pago } from "./repSustitucion.fixture.ts";

const emisor = '<cfdi:Emisor Rfc="AAA010101AAA" RegimenFiscal="601"/>';
const receptor = '<cfdi:Receptor Rfc="BBB010101BBB" Nombre="PRUEBA" RegimenFiscalReceptor="601" DomicilioFiscalReceptor="06400"';
const timbre = (uuid: string) => `<tfd:TimbreFiscalDigital xmlns:tfd="http://www.sat.gob.mx/TimbreFiscalDigital" UUID="${uuid}"/>`;
const inicio = '<cfdi:Comprobante xmlns:cfdi="http://www.sat.gob.mx/cfd/4" Version="4.0" LugarExpedicion="06000"';

export const facturaUsd = { ...factura, rfc_cliente: "BBB010101BBB" };
export const pagoUsd = { ...pago, moneda: "USD", monto: 116, monto_aplicado_factura: 116, tipo_cambio: 1 };
export const facturaXml = `${inicio} TipoDeComprobante="I" MetodoPago="PPD" Fecha="2026-08-01T12:00:00"
  Moneda="USD" TipoCambio="18.1234" SubTotal="100" Total="116">
  ${emisor}${receptor} UsoCFDI="G03"/>
  <cfdi:Conceptos>
    <cfdi:Concepto ObjetoImp="02" Importe="100" Cantidad="1" ValorUnitario="100">
      <cfdi:Impuestos><cfdi:Traslados>
        <cfdi:Traslado Base="100" Impuesto="002" TipoFactor="Tasa" TasaOCuota="0.160000" Importe="16"/>
      </cfdi:Traslados></cfdi:Impuestos>
    </cfdi:Concepto>
  </cfdi:Conceptos>
  <cfdi:Impuestos TotalImpuestosTrasladados="16"><cfdi:Traslados>
    <cfdi:Traslado Base="100" Impuesto="002" TipoFactor="Tasa" TasaOCuota="0.160000" Importe="16"/>
  </cfdi:Traslados></cfdi:Impuestos>
  <cfdi:Complemento>${timbre(factura.uuid_fiscal)}</cfdi:Complemento>
</cfdi:Comprobante>`;

export const repXml = `${inicio} TipoDeComprobante="P" Moneda="XXX" SubTotal="0" Total="0" Folio="21" Serie="P">
  ${emisor}${receptor} UsoCFDI="CP01"/>
  <cfdi:Conceptos><cfdi:Concepto Cantidad="1" Importe="0" ValorUnitario="0"/></cfdi:Conceptos>
  <cfdi:Complemento><p:Pagos xmlns:p="http://www.sat.gob.mx/Pagos20" Version="2.0">
    <p:Totales MontoTotalPagos="116"/>
    <p:Pago FechaPago="2026-08-14T12:00:00" FormaDePagoP="03" MonedaP="USD" TipoCambioP="1" Monto="116">
      <p:DoctoRelacionado IdDocumento="${factura.uuid_fiscal}" MonedaDR="USD" ObjetoImpDR="01" EquivalenciaDR="1"
        NumParcialidad="1" ImpSaldoAnt="116" ImpPagado="116" ImpSaldoInsoluto="0"/>
    </p:Pago>
  </p:Pagos>${timbre(original)}</cfdi:Complemento>
</cfdi:Comprobante>`;

export const sustitutoXml = repXml.replace(original, nuevo).replace('Folio="21"', 'Folio="22"')
  .replace(emisor, `<cfdi:CfdiRelacionados TipoRelacion="04"><cfdi:CfdiRelacionado UUID="${original}"/></cfdi:CfdiRelacionados>${emisor}`)
  .replace('MontoTotalPagos="116"', 'MontoTotalPagos="1972" TotalTrasladosBaseIVA16="1700" TotalTrasladosImpuestoIVA16="272"')
  .replace('TipoCambioP="1"', 'TipoCambioP="17"').replace('ObjetoImpDR="01"', 'ObjetoImpDR="02"')
  .replace('ImpSaldoInsoluto="0"/>', `ImpSaldoInsoluto="0">
        <p:ImpuestosDR><p:TrasladosDR><p:TrasladoDR BaseDR="100" ImpuestoDR="002" TipoFactorDR="Tasa"
          TasaOCuotaDR="0.160000" ImporteDR="16"/></p:TrasladosDR></p:ImpuestosDR>
      </p:DoctoRelacionado>
      <p:ImpuestosP><p:TrasladosP><p:TrasladoP BaseP="100" ImpuestoP="002" TipoFactorP="Tasa"
        TasaOCuotaP="0.160000" ImporteP="16"/></p:TrasladosP></p:ImpuestosP>`);

export const evidenciaUsd = { xmlFactura: facturaXml, tipoCambio: 17, fuente: "DOF", fecha: pagoUsd.fecha_pago,
  notasCredito: 0, pagosPrevios: 0, numeroPagosPrevios: 0, versionBanco: "a".repeat(64), conciliado: true };
