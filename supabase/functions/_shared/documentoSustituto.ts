import { atributo, importe, nodos, seccion } from "./xmlConciliacionCfdi.ts";
import { conciliarRepIsr, type PrevalidacionRepIsr } from "./conciliarRepIsr.ts";
import type { DocumentoFacturapiIsr } from "./conciliarCfdiIsr.ts";
import type { ImpuestoRepIsr } from "./impuestosRepIsr.ts";
import { equivalenciaDelCobro, formaPagoRepObligatoria } from "./importeRep.ts";

export interface Cobro {
  id: string; organization_id: string; factura_id: string; updated_at: string;
  uuid_rep: string; facturapi_rep_id: string; rep_xml_backup_path: string;
  fecha_pago: string; forma_pago: string; moneda: string; monto: number;
  monto_aplicado_factura: number; tipo_cambio: number; ambiente: "live" | "sandbox";
}

interface Factura {
  uuid_fiscal: string; moneda: string; rfc_cliente: string; cliente_id: string;
}

function campo(nodo: string, nombre: string) {
  const valor = atributo(nodo, nombre);
  if (!valor) throw new Error("campo_fiscal_ausente");
  return valor;
}

function impuestos(xml: string, withholding: boolean): ImpuestoRepIsr[] {
  return nodos(xml, withholding ? "RetencionDR" : "TrasladoDR").map((tag) => {
    const codigo = campo(tag, "ImpuestoDR");
    const factor = campo(tag, "TipoFactorDR");
    if (!["001", "002"].includes(codigo) || (factor !== "Exento" && factor !== "Tasa")) throw new Error("impuesto");
    return { type: codigo === "001" ? "ISR" : "IVA", factor, withholding,
      rate: factor === "Exento" ? 0 : importe(campo(tag, "TasaOCuotaDR")).toNumber(),
      base: importe(campo(tag, "BaseDR")).toNumber() };
  });
}

function cotejarOrigen(p: Cobro, f: Factura, tag: (nombre: string) => string) {
  const pago = tag("Pago");
  const dr = tag("DoctoRelacionado");
  if (campo(tag("TimbreFiscalDigital"), "UUID").toUpperCase() !== p.uuid_rep.toUpperCase()
    || campo(tag("Comprobante"), "TipoDeComprobante") !== "P"
    || campo(tag("Receptor"), "Rfc") !== f.rfc_cliente
    || campo(dr, "IdDocumento").toUpperCase() !== f.uuid_fiscal.toUpperCase()
    || campo(pago, "MonedaP") !== p.moneda || campo(dr, "MonedaDR") !== f.moneda
    || campo(pago, "FechaPago").slice(0, 10) !== p.fecha_pago
    || campo(pago, "FormaDePagoP") !== formaPagoRepObligatoria(p.forma_pago)
    || (p.moneda !== "MXN" && !importe(campo(pago, "TipoCambioP")).eq(p.tipo_cambio))) {
    throw new Error("datos_distintos");
  }
}

// El resumen de saldo actual ya incluye el pago. Reutilizar la parcialidad, bases
// y receptor del XML timbrado evita computar un segundo abono o descontar NC posteriores.
export function prepararSustitucion(p: Cobro, f: Factura, fuente: string, orgPac: string) {
  const xml = fuente.replace(/<!--[\s\S]*?-->/g, "");
  const tag = (nombre: string) => seccion(xml, nombre).etiqueta;
  cotejarOrigen(p, f, tag);
  const r = tag("Receptor"), e = tag("Emisor"), c = tag("Comprobante");
  const pago = tag("Pago"), dr = seccion(xml, "DoctoRelacionado");
  const doc = (nombre: string) => campo(dr.etiqueta, nombre);
  const forma = formaPagoRepObligatoria(p.forma_pago);
  const fecha = campo(pago, "FechaPago").slice(0, 10);
  const anterior = importe(doc("ImpSaldoAnt")), aplicado = importe(doc("ImpPagado"));
  const saldo = importe(doc("ImpSaldoInsoluto")), parcialidad = importe(doc("NumParcialidad")).toNumber();
  const objeto = doc("ObjetoImpDR");
  const original = p.uuid_rep.toUpperCase(), uuid = f.uuid_fiscal.toUpperCase();
  const montoAnterior = importe(campo(pago, "Monto")).toNumber();
  const exchange = equivalenciaDelCobro({ monto: p.monto, moneda: p.moneda,
    documento_relacionado: { moneda_dr: f.moneda, imp_pagado: p.monto_aplicado_factura } });
  if (exchange == null || !Number.isSafeInteger(parcialidad) || parcialidad < 1
    || (objeto !== "01" && objeto !== "02") || !anterior.minus(aplicado).eq(saldo)
    || !aplicado.eq(importe(p.monto_aplicado_factura).toDecimalPlaces(2))) throw new Error("datos_distintos");
  const taxes = [...impuestos(dr.contenido, false), ...impuestos(dr.contenido, true)];
  if ((objeto === "02") !== !!taxes.length) throw new Error("impuestos");
  const receptor = { id: f.cliente_id, nombre: campo(r, "Nombre"), rfc: f.rfc_cliente,
    regimen_fiscal: campo(r, "RegimenFiscalReceptor"), codigo_postal: campo(r, "DomicilioFiscalReceptor") };
  const perfil = { ambiente: p.ambiente, receptor, emisor: { facturapiOrgId: orgPac, rfc: campo(e, "Rfc"),
    regimen: campo(e, "RegimenFiscal"), cp: campo(c, "LugarExpedicion") } };
  const operacion = atributo(pago, "NumOperacion");
  const tipo = p.moneda === "MXN" ? 1 : p.tipo_cambio;
  const esperado: PrevalidacionRepIsr = { perfil,
    pago: { fecha, moneda: p.moneda, monto: p.monto, forma, tipo_cambio: tipo, referencia: operacion },
    documento: { uuid, moneda: f.moneda, equivalencia: exchange, parcialidad, saldo_anterior: anterior.toNumber(),
      importe_pagado: aplicado.toNumber(), saldo_insoluto: saldo.toNumber(), objeto_impuesto: objeto, impuestos: taxes } };
  const payload = { type: "P", series: atributo(c, "Serie") ?? undefined,
    customer: { legal_name: receptor.nombre, tax_id: receptor.rfc, tax_system: receptor.regimen_fiscal,
      address: { zip: receptor.codigo_postal } },
    related_documents: [{ relationship: "04", documents: [original] }],
    complements: [{ type: "pago", data: [{ currency: p.moneda, payment_form: forma, date: fecha,
      exchange: p.moneda === "MXN" ? undefined : tipo, numOperacion: operacion ?? undefined,
      related_documents: [{ uuid, currency: f.moneda, amount: aplicado.toNumber(), installment: parcialidad,
        last_balance: anterior.toNumber(), taxability: objeto, taxes,
        exchange: p.moneda === f.moneda ? undefined : exchange }] }] }] };
  const vista = { original, anterior: montoAnterior, recibido: p.monto, moneda: p.moneda, fecha, parcialidad,
    aplicado: aplicado.toNumber(), divisa: f.moneda, saldo: saldo.toNumber(), equivalencia: exchange, factura: uuid };
  return { payload, esperado, vista };
}

export function validarSustituto(datos: ReturnType<typeof prepararSustitucion>, claim: string,
  remoto: DocumentoFacturapiIsr, xml: string) {
  const limpio = xml.replace(/<!--[\s\S]*?-->/g, "");
  const relacion = seccion(limpio, "CfdiRelacionados");
  const ligado = seccion(relacion.contenido, "CfdiRelacionado");
  if (campo(relacion.etiqueta, "TipoRelacion") !== "04" ||
    campo(ligado.etiqueta, "UUID").toUpperCase() !== datos.vista.original ||
    remoto.uuid?.toUpperCase() === datos.vista.original || !remoto.folio_number) throw new Error("relacion_incorrecta");
  return conciliarRepIsr(datos.esperado, claim, remoto, limpio).uuid;
}

async function huella(valor: unknown) {
  const bytes = new TextEncoder().encode(JSON.stringify(valor));
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
    b => b.toString(16).padStart(2, "0")).join("");
}

export function revisionSustitucion(p: Cobro, orgPac: string, propuesta: ReturnType<typeof prepararSustitucion>) {
  return huella([p.organization_id, p.id, p.updated_at, p.facturapi_rep_id, orgPac, propuesta]);
}
