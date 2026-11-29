/**
 * Códigos adicionales CFDI 4.0 y Complemento de Pagos (REP 2.0 / CRP20*)
 * del Anexo 20 del SAT.
 */
import type { SatErrorInfo } from "./satErrorCodes";

type SatEntry = Omit<SatErrorInfo, "codigo">;

export const SAT_CFDI40_CODIGOS: Record<string, SatEntry> = {
  "CFDI40101": {
    titulo: "La versión del comprobante no es CFDI 4.0",
    accion: "Verifica que la plantilla fiscal esté configurada para emitir en versión 4.0.",
  },
  "CFDI40108": {
    titulo: "La fecha de emisión es inválida o futura",
    accion: "Ajusta la fecha del comprobante para que no exceda la hora actual ni las 72 horas previas.",
  },
  "CFDI40113": {
    titulo: "La forma de pago no corresponde al método de pago",
    accion: "Si el método es PPD, usa forma de pago 99 (Por definir). Si es PUE, elige la forma real (03, 01, etc.).",
  },
  "CFDI40114": {
    titulo: "El tipo de cambio no corresponde a la moneda",
    accion: "Para MXN no envíes tipo de cambio (o usa 1); para USD/EUR captura el tipo de cambio del día.",
  },
  "CFDI40119": {
    titulo: "El total del comprobante no coincide con subtotal e impuestos",
    accion: "Recalcula los importes de los conceptos para que subtotal − descuentos + traslados − retenciones = total.",
  },
  "CFDI40138": {
    titulo: "El RFC del emisor no coincide con el certificado",
    accion: "Carga el CSD correspondiente al RFC emisor de tu organización en Configuración → Facturación.",
  },
  "CFDI40143": {
    titulo: "La razón social del receptor no coincide con el SAT",
    accion: "Escribe el nombre o razón social del cliente exactamente como aparece en su constancia (sin régimen societario si es persona moral).",
  },
  "CFDI40144": {
    titulo: "El código postal del receptor no coincide con el SAT",
    accion: "Actualiza el código postal fiscal del cliente según su constancia de situación fiscal vigente.",
  },
  "CFDI40145": {
    titulo: "El régimen fiscal del receptor no corresponde al cliente",
    accion: "Verifica el régimen fiscal del cliente en su constancia de situación fiscal y corrígelo en su ficha.",
  },
  "CFDI40146": {
    titulo: "El uso de CFDI no es válido para el régimen del receptor",
    accion: "Selecciona un uso de CFDI compatible con el régimen fiscal del cliente (por ejemplo G03 o S01).",
  },
  "CFDI40158": {
    titulo: "La clave de producto o servicio SAT no es válida",
    accion: "Asigna una clave del catálogo c_ClaveProdServ vigente en el concepto.",
  },
  "CFDI40161": {
    titulo: "La clave de unidad SAT no es válida",
    accion: "Selecciona una clave de unidad válida del catálogo SAT (ej. E48, H87, ACT).",
  },
  "CFDI40177": {
    titulo: "El objeto de impuesto del concepto es inválido",
    accion: "Indica si cada concepto es objeto de impuesto (01, 02 o 03) antes de timbrar.",
  },
  "405": {
    titulo: "La fecha de emisión es posterior a la del timbrado",
    accion: "Ajusta la fecha del comprobante a la fecha y hora actual.",
  },
  "406": {
    titulo: "El nombre o razón social del emisor no coincide con el SAT",
    accion: "Revisa la razón social de tu organización en Configuración → Facturación.",
  },
  "407": {
    titulo: "El certificado de sello digital no está vigente para la fecha",
    accion: "Renueva el CSD en el SAT y súbelo en Configuración → Facturación.",
  },
  "204": {
    titulo: "El CFDI no es cancelable en el SAT",
    accion: "Verifica si tiene documentos relacionados vigentes (REPs o notas de crédito) y cancélalos primero.",
  },
  "206": {
    titulo: "El motivo de cancelación requiere UUID de sustitución",
    accion: "Si elegiste motivo 01, captura el folio fiscal (UUID) del CFDI que sustituye al cancelado.",
  },
};

export const SAT_REP20_CODIGOS: Record<string, SatEntry> = {
  "CRP20101": {
    titulo: "El complemento de pago debe ser versión 2.0",
    accion: "Contacta a soporte para actualizar la plantilla de REP a la versión 2.0.",
  },
  "CRP20201": {
    titulo: "La fecha de pago del REP es inválida o futura",
    accion: "Captura la fecha real en que recibiste el pago, sin exceder la fecha actual.",
  },
  "CRP20202": {
    titulo: "La forma de pago del REP no es válida",
    accion: "Elige una forma de pago bancaria válida (no uses 99 Por definir en un REP).",
  },
  "CRP20203": {
    titulo: "La moneda del pago en el REP no es válida",
    accion: "Verifica la moneda del pago (MXN, USD, etc.) y su tipo de cambio.",
  },
  "CRP20205": {
    titulo: "El monto del pago en el REP debe ser mayor a cero",
    accion: "Captura un monto pagado mayor a 0 antes de timbrar el complemento.",
  },
  "CRP20209": {
    titulo: "El folio fiscal (UUID) del documento relacionado no es válido",
    accion: "Verifica que la factura ligada al pago esté timbrada y tenga su UUID correcto.",
  },
  "CRP20213": {
    titulo: "El número de parcialidad del REP es incorrecto",
    accion: "Revisa cuántas parcialidades previas tiene la factura y captura el consecutivo correcto.",
  },
  "CRP20214": {
    titulo: "El saldo anterior no coincide con los pagos previos",
    accion: "Verifica el saldo insoluto de la factura antes de aplicar este pago.",
  },
  "CRP20215": {
    titulo: "El importe pagado supera el saldo insoluto de la factura",
    accion: "Reduce el monto aplicado para que no exceda el saldo pendiente de la factura.",
  },
  "CRP20220": {
    titulo: "Los impuestos trasladados del REP no cuadran",
    accion: "Recalcula los impuestos proporcionales al pago; la suma debe coincidir con el total del REP.",
  },
};
