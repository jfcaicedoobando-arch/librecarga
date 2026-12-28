import { Decimal } from "npm:decimal.js@10.6.0";
import { facturaFiscalRep } from "../_shared/facturaFiscalRep.ts";
import { consultarPerfilProveedor } from "../_shared/facturapiPerfilProveedor.ts";
import { verificarLlaveCfdiOrigen } from "../_shared/perfilCfdiOrigen.ts";
import { atributo, importe, nodos, seccion } from "../_shared/xmlConciliacionCfdi.ts";
import type { Propuesta } from "./pasosSustitucion.ts";

interface Datos {
  propuesta: Propuesta;
  org: string;
  ruta: string | null;
  xml: string;
  sdk: Parameters<typeof verificarLlaveCfdiOrigen>[1];
  descargar: (ruta: string) => Promise<Blob | null>;
  consultarPerfil?: typeof consultarPerfilProveedor;
}

const centavos = (monto: Decimal) => monto.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
const postal = (cp: string | null) => cp && /^\d{5}$/.test(cp) ? cp : null;

async function lugarActual({ sdk, propuesta, consultarPerfil = consultarPerfilProveedor }: Datos) {
  const { perfil } = propuesta.esperado;
  if (sdk.ambiente !== perfil.ambiente || sdk.facturapiOrgId !== perfil.emisor.facturapiOrgId) return null;
  try {
    const datos = await consultarPerfil(sdk.apiKey);
    const cp = postal(datos.codigo_postal);
    if (!cp) return null;
    const candidato = { ...perfil, emisor: { ...perfil.emisor, cp } };
    return await verificarLlaveCfdiOrigen(candidato, sdk, async () => datos) ? cp : null;
  } catch {
    return null;
  }
}

function corresponde(xml: string, cab: string, propuesta: Propuesta) {
  const { vista, esperado: { perfil } } = propuesta;
  const timbre = seccion(seccion(xml, "Complemento").contenido, "TimbreFiscalDigital").etiqueta;
  const fecha = atributo(cab, "Fecha")?.slice(0, 10);
  return atributo(cab, "Version") === "4.0" && atributo(cab, "Moneda") === vista.divisa &&
    atributo(cab, "TipoDeComprobante") === "I" && atributo(cab, "MetodoPago") === "PPD" &&
    fecha && /^\d{4}-\d\d-\d\d$/.test(fecha) && fecha <= vista.fecha &&
    nodos(xml, "TimbreFiscalDigital").length === 1 && atributo(timbre, "UUID")?.toUpperCase() === vista.factura &&
    atributo(seccion(xml, "Emisor").etiqueta, "Rfc") === perfil.emisor.rfc &&
    atributo(seccion(xml, "Receptor").etiqueta, "Rfc") === perfil.receptor.rfc;
}

async function leerFactura({ propuesta, org, ruta, descargar }: Datos) {
  const { vista } = propuesta;
  if (!ruta || !/^[0-9A-F]{8}(?:-[0-9A-F]{4}){3}-[0-9A-F]{12}$/i.test(vista.factura) ||
    ruta.toUpperCase() !== (org + "/emitidas/" + vista.factura + ".xml").toUpperCase()) return null;
  try {
    const archivo = await descargar(ruta);
    if (!archivo?.size || archivo.size > 2_000_000) return null;
    const xml = (await archivo.text()).replace(/<!--[\s\S]*?-->/g, "");
    if (/<!/.test(xml)) return null;
    const cab = seccion(xml, "Comprobante").etiqueta;
    if (!corresponde(xml, cab, propuesta)) return null;
    const { total, traslados } = facturaFiscalRep(xml);
    const iva = traslados.reduce((s, t) => s.plus(centavos(t.impuesto)), new Decimal(0));
    return { cp: postal(atributo(cab, "LugarExpedicion")), total: total.toNumber(), iva: iva.toNumber() };
  } catch {
    return null;
  }
}

// Proyección de lectura, limitada a un solo traslado. No sumar tasas distintas,
// ni reutilizar el IVA redondeado del total de la factura en cada parcialidad.
function estimar({ esperado: { documento } }: Propuesta) {
  const [g] = documento.impuestos;
  if (documento.impuestos.length !== 1 || g.type !== "IVA" || g.factor !== "Tasa" ||
    g.withholding || ![0.16, 0.08, 0].includes(g.rate) || !Number.isFinite(g.base) || g.base <= 0) return null;
  const iva = new Decimal(g.base).times(g.rate).toDecimalPlaces(6, Decimal.ROUND_HALF_UP);
  const pesos = iva.div(documento.equivalencia);
  return { base: g.base, tasa: g.rate, ivaUsd: iva.toNumber(), antes: pesos.toFixed(6), ivaMxn: centavos(pesos).toNumber() };
}

function original(xml: string) {
  try {
    const dr = seccion(xml, "DoctoRelacionado");
    const equivalencia = importe(atributo(dr.etiqueta, "EquivalenciaDR"));
    const totales = seccion(xml, "Totales").etiqueta;
    const traslados = nodos(dr.contenido, "TrasladoDR");
    const [t] = traslados;
    if (!equivalencia.gt(0) || traslados.length !== 1 || atributo(t, "ImpuestoDR") !== "002" ||
      atributo(t, "TipoFactorDR") !== "Tasa" || nodos(xml, "RetencionDR").length) return null;
    const tasa = importe(atributo(t, "TasaOCuotaDR")).times(100);
    if (!["0", "8", "16"].includes(tasa.toString())) return null;
    const ivaMxn = importe(atributo(totales, "TotalTrasladosImpuestoIVA" + tasa.toString()));
    const ivaUsd = importe(atributo(t, "ImporteDR"));
    if (![ivaUsd, ivaMxn, equivalencia].every(v => v.eq(v.toNumber()))) return null;
    return { ivaMxn: ivaMxn.toNumber(), ivaUsd: ivaUsd.toNumber(), equivalencia: equivalencia.toNumber() };
  } catch {
    return null;
  }
}

// No incluir en la revisión firmada, la reserva, la solicitud al PAC ni la
// confirmación. El CP definitivo se coteja contra el XML en lugarExpedicionRep.
export async function compararMxn(datos: Datos) {
  const { propuesta, xml } = datos;
  if (propuesta.vista.moneda !== "MXN" || propuesta.vista.divisa !== "USD") return undefined;
  const [factura, cpVigente] = await Promise.all([leerFactura(datos), lugarActual(datos)]);
  return { factura, cpVigente, cpOriginal: postal(propuesta.esperado.perfil.emisor.cp),
    original: original(xml.replace(/<!--[\s\S]*?-->/g, "")), estimacion: estimar(propuesta) };
}
