import type { Cobro } from "./documentoSustituto.ts";

export const original = "AA000000-0000-4000-8000-000000000001";
export const nuevo = "BB000000-0000-4000-8000-000000000002";
export const factura = { uuid_fiscal: "CC000000-0000-4000-8000-000000000003", moneda: "USD",
  rfc_cliente: "EKU9003173C9", cliente_id: "cliente" };
export const pago: Cobro = { id: "pago", organization_id: "org", factura_id: "doc", updated_at: "1",
  uuid_rep: original, facturapi_rep_id: "anterior", rep_xml_backup_path: "anterior.xml",
  fecha_pago: "2026-08-14", forma_pago: "03", moneda: "MXN", monto: 23141.03,
  monto_aplicado_factura: 1356.4496, tipo_cambio: 17.06, ambiente: "sandbox" };
export const xml = `<cfdi:Comprobante xmlns:cfdi="http://www.sat.gob.mx/cfd/4" Version="4.0" TipoDeComprobante="P" Moneda="XXX"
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
export const fuente = xml.replace(nuevo, original).replaceAll("23141.03", "23144.70").replace("0.0586166649","0.0586073716")
  .replace(/<cfdi:CfdiRelacionados.*CfdiRelacionados>/, "");
