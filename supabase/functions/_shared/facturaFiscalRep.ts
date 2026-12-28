import { Decimal } from "npm:decimal.js@10.6.0";
import { atributo, importe, nodos, seccion } from "./xmlConciliacionCfdi.ts";

interface Grupo {
  factor: "Tasa" | "Exento";
  tasa: Decimal;
  base: Decimal;
  impuesto: Decimal;
}

const cero = new Decimal(0);
const redondear = (n: Decimal) => n.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
const clave = (g: Grupo) => g.factor + "/" + g.tasa.toString();

function decimal(tag: string, campo: string, defecto?: string) {
  const valor = importe(atributo(tag, campo) ?? defecto);
  if (valor.decimalPlaces() > 6 || !valor.isFinite() || !valor.eq(valor.toNumber())) throw new Error("REP_IMPUESTOS");
  return valor;
}

function traslado(tag: string): Grupo {
  const factor = atributo(tag, "TipoFactor");
  const base = decimal(tag, "Base");
  if (atributo(tag, "Impuesto") !== "002" || !base.gt(0)) throw new Error("REP_PERFIL");
  if (factor === "Exento") {
    if (atributo(tag, "TasaOCuota") != null || atributo(tag, "Importe") != null) throw new Error("REP_IMPUESTOS");
    return { factor, tasa: cero, base, impuesto: cero };
  }
  if (factor !== "Tasa") throw new Error("REP_PERFIL");
  const tasa = decimal(tag, "TasaOCuota");
  if (!["0", "0.08", "0.16"].includes(tasa.toString())) throw new Error("REP_PERFIL");
  return { factor, tasa, base, impuesto: decimal(tag, "Importe") };
}

function agregar(grupos: Map<string, Grupo>, tag: string, contenido: string, neto: Decimal) {
  const objeto = atributo(tag, "ObjetoImp");
  if (objeto === "01" && !nodos(contenido, "Impuestos").length && !nodos(contenido, "Traslado").length) return;
  if (objeto !== "02") throw new Error("REP_PERFIL");
  const impuestos = seccion(contenido, "Impuestos").contenido;
  const traslados = seccion(impuestos, "Traslados").contenido;
  const g = traslado(seccion(traslados, "Traslado").etiqueta);
  const precision = Math.max(2, g.impuesto.decimalPlaces());
  if (nodos(contenido, "Traslado").length !== 1 || !g.base.eq(neto)
    || !g.base.times(g.tasa).toDecimalPlaces(precision, Decimal.ROUND_HALF_UP).eq(g.impuesto)) {
    throw new Error("REP_IMPUESTOS");
  }
  const previo = grupos.get(clave(g));
  if (previo) {
    previo.base = previo.base.plus(g.base);
    previo.impuesto = previo.impuesto.plus(g.impuesto);
  } else grupos.set(clave(g), g);
}

function agruparLineas(xml: string) {
  const grupos = new Map<string, Grupo>();
  let subtotal = cero, descuento = cero;
  const lineas = xml.match(/<(?:[\w.-]+:)?Concepto(?=[\s/>])[^>]*?(?:\/\s*>|>[\s\S]*?<\/(?:[\w.-]+:)?Concepto\s*>)/g);
  if (!lineas || lineas.length !== nodos(xml, "Concepto").length) throw new Error("REP_XML");
  for (const linea of lineas) {
    const { etiqueta, contenido } = seccion(linea, "Concepto");
    const bruto = decimal(etiqueta, "Importe");
    const rebaja = decimal(etiqueta, "Descuento", "0");
    if (rebaja.gt(bruto)) throw new Error("REP_IMPUESTOS");
    subtotal = subtotal.plus(bruto);
    descuento = descuento.plus(rebaja);
    agregar(grupos, etiqueta, contenido, bruto.minus(rebaja));
  }
  return { grupos, subtotal: redondear(subtotal), descuento: redondear(descuento) };
}

function cotejarGrupos(xml: string, grupos: Map<string, Grupo>) {
  if (!grupos.size && !nodos(xml, "Impuestos").length && !nodos(xml, "Traslado").length) return cero;
  const globales = seccion(xml, "Impuestos");
  const lista = nodos(seccion(globales.contenido, "Traslados").contenido, "Traslado");
  const pendientes = new Map(grupos);
  let total = cero;
  for (const tag of lista) {
    const g = traslado(tag);
    const esperado = pendientes.get(clave(g));
    if (!esperado || !redondear(esperado.base).eq(g.base) || !redondear(esperado.impuesto).eq(g.impuesto)) {
      throw new Error("REP_IMPUESTOS");
    }
    pendientes.delete(clave(g));
    total = total.plus(g.impuesto);
  }
  if (pendientes.size || !lista.length || lista.length !== nodos(xml, "Traslado").length
    || !total.eq(decimal(globales.etiqueta, "TotalImpuestosTrasladados", "0"))) throw new Error("REP_IMPUESTOS");
  return total;
}

export function facturaFiscalRep(xml: string) {
  const cfdi = seccion(xml, "Comprobante");
  if (nodos(xml, "Retencion").length || nodos(xml, "Impuestos").some(t =>
    !decimal(t, "TotalImpuestosRetenidos", "0").isZero())) throw new Error("REP_RETENCIONES");
  if (nodos(xml, "ImpuestosLocales").length) throw new Error("REP_PERFIL");
  const conceptos = seccion(cfdi.contenido, "Conceptos").contenido;
  const { grupos, subtotal, descuento } = agruparLineas(conceptos);
  const iva = cotejarGrupos(cfdi.contenido.replace(conceptos, ""), grupos);
  const total = decimal(cfdi.etiqueta, "Total");
  if (total.lte(0) || !subtotal.eq(decimal(cfdi.etiqueta, "SubTotal"))
    || !descuento.eq(decimal(cfdi.etiqueta, "Descuento", "0")) || !subtotal.minus(descuento).plus(iva).eq(total)) {
    throw new Error("REP_IMPUESTOS");
  }
  const traslados = [...grupos].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([, g]) => g);
  return { total, traslados, mixta: traslados.length > 1 ||
    (traslados.length === 1 && !redondear(traslados[0].base).eq(subtotal.minus(descuento))) };
}

// Conservar el residuo del último pago mediante diferencias acumuladas.
// La base de un pago se deriva de la factura y el corte anterior, nunca del REP.
export function distribuirFactura(factura: ReturnType<typeof facturaFiscalRep>, anterior: Decimal, aplicado: Decimal) {
  const usado = factura.total.minus(anterior);
  if (usado.gt(0) && factura.mixta) throw new Error("REP_REPARTO");
  return factura.traslados.map((grupo) => {
    const acumulado = (monto: Decimal) => monto.times(grupo.base).div(factura.total).toDecimalPlaces(6, Decimal.ROUND_HALF_UP);
    const base = acumulado(usado.plus(aplicado)).minus(acumulado(usado));
    const impuesto = base.times(grupo.tasa).toDecimalPlaces(6, Decimal.ROUND_HALF_UP);
    if (!base.gt(0) || base.gt(grupo.base) || redondear(impuesto).gt(redondear(grupo.impuesto))
      || (aplicado.eq(factura.total) && !redondear(impuesto).eq(redondear(grupo.impuesto)))) {
      throw new Error("REP_IMPUESTOS");
    }
    return { factor: grupo.factor, tasa: grupo.tasa.toNumber(), base: base.toNumber(), importe: impuesto.toNumber() };
  });
}
