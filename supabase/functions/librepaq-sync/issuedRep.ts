import { Decimal } from "npm:decimal.js@10.6.0";
import { normalizarFormaPago } from "../_shared/importeRep.ts";
import { atributo, importe, nodos, seccion } from "../_shared/xmlConciliacionCfdi.ts";
import type { SourceData } from "./contract.ts";

// El lector de atributos compartido toma la primera coincidencia. Una segunda
// declaración impediría determinar qué paridad certificó el comprobante.
function assertUniqueAttributes(tag: string) {
  const seen = new Set<string>();
  for (const match of tag.matchAll(/\s([\w.:-]+)\s*=\s*(?:"[^"]*"|'[^']*')/g)) {
    const key = match[1].toLowerCase();
    if (seen.has(key)) throw new Error("REP_ATRIBUTO_DUPLICADO");
    seen.add(key);
  }
}

// Incluso para una remesa, LibreCarga emite un REP por aplicación a factura.
function paymentNodes(xml: string) {
  const clean = xml.replace(/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>/g, "");
  const root = seccion(clean, "Comprobante");
  const complement = seccion(root.contenido, "Complemento");
  const stamp = seccion(complement.contenido, "TimbreFiscalDigital").etiqueta;
  const payments = seccion(complement.contenido, "Pagos");
  const totals = seccion(payments.contenido, "Totales").etiqueta;
  const payment = seccion(payments.contenido, "Pago");
  const invoice = seccion(payment.contenido, "DoctoRelacionado").etiqueta;
  const unique = ["TimbreFiscalDigital", "Pagos", "Pago", "DoctoRelacionado", "Totales"];
  if (unique.some((name) => nodos(clean, name).length !== 1) || atributo(payments.etiqueta, "Version") !== "2.0") {
    throw new Error("REP_AMBIGUO");
  }
  [root.etiqueta, stamp, payments.etiqueta, totals, payment.etiqueta, invoice].forEach(assertUniqueAttributes);
  return { payment: payment.etiqueta, invoice, totals };
}

function matchesPayment(payment: string, data: SourceData) {
  const date = atributo(payment, "FechaPago");
  const method = normalizarFormaPago(data.method);
  return date && /^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(date) &&
    date.slice(0, 10) === data.paymentOn && atributo(payment, "MonedaP") === data.currency &&
    (!data.method || (method && atributo(payment, "FormaDePagoP") === method)) &&
    data.amount > 0 && importe(atributo(payment, "Monto")).eq(data.amount);
}

export function issuedRepIssue(xml: string, data: SourceData): string | undefined {
  if (data.state !== "active" || !["USD", "EUR"].includes(data.currency)) return;
  try {
    const { payment, invoice, totals } = paymentNodes(xml);
    if (!data.relatedUuid || atributo(invoice, "IdDocumento")?.toUpperCase() !== data.relatedUuid.toUpperCase()) {
      return "La factura relacionada del XML del REP difiere del cobro";
    }
    if (!matchesPayment(payment, data)) return "La fecha, moneda, forma o importe del XML del REP difiere del cobro";
    // El TC del evento lo acredita la fuente fiscal. Nunca usar EquivalenciaDR,
    // el día de timbrado o el cociente de totales como sustitutos de TipoCambioP.
    const rate = importe(atributo(payment, "TipoCambioP"));
    if (data.rate == null || !rate.gt(1) || rate.decimalPlaces() > 6 || !rate.eq(data.rate)) {
      return "El tipo de cambio del XML del REP no coincide con la paridad acreditada";
    }
    const pesos = rate.times(data.amount).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    if (!importe(atributo(totals, "MontoTotalPagos")).eq(pesos)) return "El total en pesos del REP difiere del cobro";
  } catch {
    return "El XML del REP no acredita un pago único con tipo de cambio verificable";
  }
}
