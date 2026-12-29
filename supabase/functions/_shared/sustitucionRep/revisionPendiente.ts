import { conciliarLugarExpedicion, type CotejoLugarExpedicion } from "./lugarExpedicionRep.ts";

function motivoXml(error: unknown) {
  const clave = error instanceof Error ? error.message : "";
  if (clave === "lugar_expedicion") return "Revisa el CP de expedición del XML y el domicilio del mismo emisor en Facturapi.";
  if (clave === "pago_rep_no_coincide") return "Revisa la fecha, forma de pago, referencia, moneda e importe contra el cobro.";
  if (clave === "documento_relacionado_rep_no_coincide") return "Revisa la factura, parcialidad, saldo y equivalencia del XML.";
  if (clave === "relacion_incorrecta") return "Verifica que el XML del sustituto identifique al original con la relación 04.";
  if (clave === "identidad_o_cabecera_rep_no_coincide") return "Revisa el emisor, receptor, folio y UUID del XML recuperado.";
  if (/impuesto|traslado|retencion|totales|REP_TOTALES/.test(clave)) return "Revisa el IVA, los redondeos y los totales del XML recuperado.";
  return "Falta cotejar el XML del sustituto con el emisor y el cobro. Pide a Contabilidad que revise los comprobantes.";
}

// Una sola petición. No persistir textos del proveedor ni cambiar cómo se
// acredita la evidencia. Si el cotejo falla seguirá en fase «emitiendo».
export function revisionPendiente() {
  let aviso: string | undefined;
  return {
    async cotejar(datos: CotejoLugarExpedicion) {
      try {
        return await conciliarLugarExpedicion(datos);
      } catch (error) {
        aviso = motivoXml(error);
        throw error;
      }
    },
    pendiente(motivo: unknown) {
      if (aviso) return;
      if (motivo === "xml_pendiente") aviso = "Falta descargar el XML del sustituto desde Facturapi.";
      else if (motivo === "respaldo_xml_pendiente") aviso = "Se cotejó el XML. Falta guardar su respaldo.";
      else aviso = "Falta confirmar con Facturapi la identidad y vigencia del sustituto de este cobro.";
    },
    get aviso() { return aviso; },
  };
}
