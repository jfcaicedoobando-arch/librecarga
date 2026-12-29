import { createHash } from "node:crypto";
import { ConflictoFechasRep } from "./diagnosticoRep.ts";
import { Decimal } from "npm:decimal.js@10.6.0";
import { atributo, importe, nodos, seccion } from "./xmlConciliacionCfdi.ts";
import { facturaFiscalRep, distribuirFactura } from "./facturaFiscalRep.ts";
import type { ImpuestoRepIsr } from "./impuestosRepIsr.ts";

export interface EvidenciaFiscalRep {
  xmlFactura: string; tipoCambio: number; fuente: string; fecha: string;
  notasCredito: number; pagosPrevios: number; numeroPagosPrevios?: number;
  versionBanco: string; conciliado: boolean; versionFuente?: string;
  totalFactura?: number; fechaFactura?: string | null;
}

interface Corte {
  fecha: string; parcialidad: number; uuid: string; moneda: string; monedaDr: string;
  emisor: string; receptor: string; anterior: Decimal; aplicado: Decimal; recibido: number;
}

const pesos = (valor: Decimal, tc: number) => valor.times(tc).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
const sha = (texto: string) => createHash("sha256").update(texto, "utf8").digest("hex");
type Grupos = ReturnType<typeof distribuirFactura>;

function validarSoporte(e: EvidenciaFiscalRep, c: Corte) {
  if (e.fecha !== c.fecha) throw new Error("REP_FECHA");
  if (!e.fuente?.trim() || !Number.isFinite(e.tipoCambio) || e.tipoCambio < 5 || e.tipoCambio > 40
    || importe(e.tipoCambio).decimalPlaces() > 6) throw new Error("REP_TASA");
  if (typeof e.conciliado !== "boolean" || (e.conciliado && !/^[a-f0-9]{64}$/.test(e.versionBanco))) throw new Error("REP_BANCO");
}

function validarRep(rep: string) {
  const { etiqueta: encabezadoPago, contenido } = seccion(rep, "Comprobante");
  const complemento = seccion(contenido, "Complemento").contenido;
  seccion(complemento, "TimbreFiscalDigital");
  const pagos = seccion(complemento, "Pagos");
  seccion(pagos.contenido, "Totales");
  seccion(seccion(pagos.contenido, "Pago").contenido, "DoctoRelacionado");
  if (atributo(encabezadoPago, "Version") !== "4.0" || atributo(encabezadoPago, "Moneda") !== "XXX"
    || !importe(atributo(encabezadoPago, "Total")).eq(0)
    || !importe(atributo(encabezadoPago, "SubTotal")).eq(0)
    || atributo(pagos.etiqueta, "Version") !== "2.0" || nodos(rep, "Pagos").length !== 1) throw new Error("REP_IDENTIDAD");
}

function cotejarIdentidad(xml: string, c: Corte, cabecera: string) {
  const timbre = seccion(seccion(xml, "Complemento").contenido, "TimbreFiscalDigital").etiqueta;
  if (c.moneda !== "USD" || c.monedaDr !== "USD" || atributo(cabecera, "Version") !== "4.0"
    || atributo(cabecera, "Moneda") !== "USD" || atributo(cabecera, "TipoDeComprobante") !== "I"
    || atributo(cabecera, "MetodoPago") !== "PPD" || nodos(xml, "TimbreFiscalDigital").length !== 1
    || atributo(timbre, "UUID")?.toUpperCase() !== c.uuid
    || atributo(seccion(xml, "Emisor").etiqueta, "Rfc") !== c.emisor
    || atributo(seccion(xml, "Receptor").etiqueta, "Rfc") !== c.receptor) throw new Error("REP_IDENTIDAD");
}

function cotejarEvidencia(e: EvidenciaFiscalRep, c: Corte, rep: string) {
  if (!e.xmlFactura || e.xmlFactura.length > 2_000_000 || /<!/.test(rep)) throw new Error("REP_XML");
  validarSoporte(e, c);
  validarRep(rep);
  const xml = e.xmlFactura.replace(/<!--[\s\S]*?-->/g, "");
  if (/<!/.test(xml)) throw new Error("REP_XML");
  const cabecera = seccion(xml, "Comprobante").etiqueta;
  cotejarIdentidad(xml, c, cabecera);
  const emision = atributo(cabecera, "Fecha")?.slice(0, 10);
  if (!emision || !/^\d{4}-\d\d-\d\d$/.test(emision) || emision > c.fecha
    || (e.fechaFactura !== undefined && e.fechaFactura !== emision)) {
    throw new ConflictoFechasRep(e.fechaFactura, emision, c.fecha);
  }
  const factura = facturaFiscalRep(xml);
  if (e.totalFactura != null && !factura.total.eq(e.totalFactura)) throw new Error("REP_IDENTIDAD");
  return factura;
}

function cotejarCorte(e: EvidenciaFiscalRep, c: Corte, total: Decimal) {
  const cantidad = e.numeroPagosPrevios ?? 0;
  if (!Number.isSafeInteger(cantidad) || cantidad < 0 || cantidad + 1 !== c.parcialidad
    || (cantidad === 0) !== (e.pagosPrevios === 0)
    || ![e.pagosPrevios, e.notasCredito].every(n => Number.isFinite(n) && n >= 0)
    || !total.minus(e.notasCredito).minus(e.pagosPrevios).eq(c.anterior)
    || !c.aplicado.eq(c.recibido) || c.aplicado.lte(0) || c.aplicado.gt(c.anterior)
    || c.aplicado.decimalPlaces() > 2 || c.anterior.decimalPlaces() > 2) throw new Error("REP_PARCIALIDAD");
}

function ivaAnterior(xml: string) {
  const traslados = nodos(xml, "TrasladoDR");
  if (nodos(xml, "RetencionDR").length || nodos(xml, "RetencionP").length
    || /\sTotalRetenciones\w+\s*=/.test(seccion(xml, "Totales").etiqueta)) throw new Error("REP_RETENCIONES");
  if (traslados.some(t => atributo(t, "ImpuestoDR") !== "002")) throw new Error("REP_PERFIL");
  return traslados.reduce((suma, t) => suma.plus(importe(atributo(t, "ImporteDR")
    ?? (atributo(t, "TipoFactorDR") === "Exento" ? "0" : null))), new Decimal(0));
}

function trasladadoMxn(grupos: Grupos, tc: number) {
  return grupos.reduce((suma, g) => suma.plus(pesos(importe(g.importe), tc)), new Decimal(0));
}

function cotejarTotalesIva(xml: string, grupos: Grupos, tipoCambio: number, ivaMxn: number) {
  const totales = seccion(xml, "Totales").etiqueta;
  const esperados = new Map<string, Decimal>();
  for (const g of grupos) {
    const sufijo = g.factor === "Exento" ? "Exento" : importe(g.tasa).times(100).toString();
    esperados.set("TotalTrasladosBaseIVA" + sufijo, pesos(importe(g.base), tipoCambio));
    if (g.factor !== "Exento") esperados.set("TotalTrasladosImpuestoIVA" + sufijo, pesos(importe(g.importe), tipoCambio));
  }
  const campos = totales.match(/\sTotal(?:Traslados|Retenciones)\w+\s*=/g) ?? [];
  if (campos.length !== esperados.size || !trasladadoMxn(grupos, tipoCambio).eq(ivaMxn)) throw new Error("REP_IMPUESTOS");
  for (const [nombre, valor] of esperados) {
    if (!importe(atributo(totales, nombre)).eq(valor)) throw new Error("REP_IMPUESTOS");
  }
}

function coincideGrupo(tag: string, nivel: string, g: Grupos[number]) {
  if (atributo(tag, "Impuesto" + nivel) !== "002" || atributo(tag, "TipoFactor" + nivel) !== g.factor
    || !importe(atributo(tag, "Base" + nivel)).eq(g.base)) return false;
  const tasa = atributo(tag, "TasaOCuota" + nivel), cantidad = atributo(tag, "Importe" + nivel);
  if (g.factor === "Exento") return tasa == null && cantidad == null;
  return importe(tasa).eq(g.tasa) && importe(cantidad).eq(g.importe);
}

// El validador general coteja bases, factores y totales declarados. También se
// exige que el XML nuevo represente los importes que aprobó el contador.
function validarIvaAprobado(xml: string, grupos: Grupos, tipoCambio: number, ivaMxn: number) {
  cotejarTotalesIva(xml, grupos, tipoCambio, ivaMxn);
  for (const nivel of ["DR", "P"]) {
    const traslados = nodos(xml, "Traslado" + nivel);
    if (traslados.length !== grupos.length) throw new Error("REP_IMPUESTOS");
    for (const g of grupos) {
      if (!traslados.some(t => coincideGrupo(t, nivel, g))) throw new Error("REP_IMPUESTOS");
    }
  }
}

export function validarTotalesAprobados(xml: string, fiscal: ReturnType<typeof calcularFiscalRep>["fiscal"]) {
  const total = importe(atributo(seccion(xml, "Totales").etiqueta, "MontoTotalPagos"));
  if (!total.eq(fiscal.totalMxn)) throw new Error("REP_TOTALES");
  validarIvaAprobado(xml, fiscal.grupos, fiscal.tipoCambio, fiscal.ivaMxn);
}

function comparar(xml: string, tc: Decimal, grupos: Grupos) {
  const doc = seccion(xml, "DoctoRelacionado");
  if (atributo(doc.etiqueta, "ObjetoImpDR") !== (grupos.length ? "02" : "01")) return false;
  try {
    validarIvaAprobado(xml, grupos, tc.toNumber(), trasladadoMxn(grupos, tc.toNumber()).toNumber());
    return true;
  } catch {
    return false;
  }
}

export function calcularFiscalRep(e: EvidenciaFiscalRep, c: Corte, rep: string, original: string) {
  const factura = cotejarEvidencia(e, c, rep);
  cotejarCorte(e, c, factura.total);
  const grupos = distribuirFactura(factura, c.anterior, c.aplicado);
  const taxes: ImpuestoRepIsr[] = grupos.map(g => ({ type: "IVA", factor: g.factor, rate: g.tasa, withholding: false, base: g.base }));
  const objeto = grupos.length ? "02" as const : "01" as const;
  const pago = seccion(rep, "Pago").etiqueta;
  const monto = importe(atributo(pago, "Monto"));
  const tc = importe(atributo(pago, "TipoCambioP"));
  const totalAnterior = importe(atributo(seccion(rep, "Totales").etiqueta, "MontoTotalPagos"));
  const total = pesos(c.aplicado, e.tipoCambio);
  if (!importe(atributo(seccion(rep, "DoctoRelacionado").etiqueta, "EquivalenciaDR")).eq(1)) throw new Error("REP_PARCIALIDAD");
  const diferencias: string[] = [];
  if (!monto.eq(c.recibido)) diferencias.push("monto");
  if (!tc.eq(e.tipoCambio)) diferencias.push("tipoCambio");
  if (!comparar(rep, tc, grupos)) diferencias.push("iva");
  if (!totalAnterior.eq(total)) diferencias.push("totales");
  const fiscal = { tipoCambioAnterior: tc.toNumber(), tipoCambio: e.tipoCambio, fuente: e.fuente, fecha: e.fecha,
    ivaAnterior: ivaAnterior(rep).toNumber(), iva: grupos.reduce((s, g) => s.plus(g.importe), new Decimal(0)).toNumber(),
    totalMxnAnterior: totalAnterior.toNumber(), totalMxn: total.toNumber(), ivaMxn: trasladadoMxn(grupos, e.tipoCambio).toNumber(),
    diferencias, grupos, conciliado: e.conciliado, versionBanco: e.versionBanco };
  const huellas = { factura: sha(e.xmlFactura), original: sha(original),
    corte: sha(JSON.stringify([e.pagosPrevios, e.numeroPagosPrevios ?? 0, e.notasCredito, e.versionFuente])) };
  return { fiscal, taxes, objeto, huellas };
}
