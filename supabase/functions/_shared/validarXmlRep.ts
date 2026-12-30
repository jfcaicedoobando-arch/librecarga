import { SaxesParser, type SaxesTagNS } from "npm:saxes@6.0.0";
import { esUuid } from "./uuid.ts";

export interface IdentidadXmlRep {
  uuid: string;
  sustituye?: string;
  emisor: string;
  receptor: string;
  factura: string;
  ambiente: "live" | "sandbox";
}

const cfdi = "http://www.sat.gob.mx/cfd/4";
const pagos = "http://www.sat.gob.mx/Pagos20";
const tfd = "http://www.sat.gob.mx/TimbreFiscalDigital";
const rutas: Record<string, [string, string]> = {
  Comprobante: [cfdi, ""],
  Emisor: [cfdi, "Comprobante"],
  Receptor: [cfdi, "Comprobante"],
  Complemento: [cfdi, "Comprobante"],
  TimbreFiscalDigital: [tfd, "Comprobante/Complemento"],
  Pagos: [pagos, "Comprobante/Complemento"],
  Pago: [pagos, "Comprobante/Complemento/Pagos"],
  DoctoRelacionado: [pagos, "Comprobante/Complemento/Pagos/Pago"],
  CfdiRelacionados: [cfdi, "Comprobante"],
  CfdiRelacionado: [cfdi, "Comprobante/CfdiRelacionados"],
};

function invalido(): never {
  throw new Error("REP_XML_INVALIDO");
}

// Todos los nodos de identidad se verifican por ruta y espacio de nombres.
// Se conserva el archivo tal cual, sin serializar nuevamente el comprobante.
function leer(xml: string) {
  const parser = new SaxesParser({ xmlns: true });
  const pila: string[] = [];
  const unicos = new Map<string, SaxesTagNS>();
  const documentos: SaxesTagNS[] = [];
  const relaciones: SaxesTagNS[] = [];
  parser.on("doctype", invalido);
  parser.on("processinginstruction", invalido);
  parser.on("error", invalido);
  parser.on("opentag", tag => {
    if (pila.length >= 32) invalido();
    const nombre = tag.local;
    if (Object.hasOwn(rutas, nombre)) {
      const [ns, padre] = rutas[nombre];
      if (tag.uri !== ns || pila.join("/") !== padre) invalido();
      if (nombre === "DoctoRelacionado") documentos.push(tag);
      else if (nombre === "CfdiRelacionado") relaciones.push(tag);
      else if (nombre !== "Pago") {
        if (unicos.has(nombre)) invalido();
        unicos.set(nombre, tag);
      }
    }
    pila.push(nombre);
  });
  parser.on("closetag", () => { pila.pop(); });
  parser.write(xml).close();
  const campo = (nodo: string, clave: string) => unicos.get(nodo)?.attributes[clave]?.value || invalido();
  return { campo, documentos, relaciones };
}

function comprobarTimbre(campo: ReturnType<typeof leer>["campo"], esperado: IdentidadXmlRep) {
  const timbre = (clave: string) => campo("TimbreFiscalDigital", clave);
  const raiz = (clave: string) => campo("Comprobante", clave);
  if (raiz("Version") !== "4.0" || raiz("TipoDeComprobante") !== "P" || raiz("Moneda") !== "XXX"
    || !/^0(?:\.0+)?$/.test(raiz("Total")) || !/^0(?:\.0+)?$/.test(raiz("SubTotal"))
    || timbre("Version") !== "1.1" || timbre("UUID").toUpperCase() !== esperado.uuid.toUpperCase()
    || timbre("SelloCFD") !== raiz("Sello") || !timbre("SelloSAT").trim() || !timbre("FechaTimbrado").trim()) invalido();

  for (const serie of [raiz("NoCertificado"), timbre("NoCertificadoSAT")]) {
    if (!/^\d{20}$/.test(serie) || (esperado.ambiente === "live" && /^[23]0001000000/.test(serie))) invalido();
  }
}

export function validarXmlRep(xml: string, esperado: IdentidadXmlRep) {
  if (esperado.ambiente === "live" && /\b(?:sin\s+valor\s+fiscal|(?:documento|cfdi)\s+de\s+pruebas?|sandbox)\b/i.test(xml)) {
    invalido();
  }
  const { campo, documentos, relaciones } = leer(xml);
  comprobarTimbre(campo, esperado);
  if (campo("Emisor", "Rfc").toUpperCase() !== esperado.emisor.toUpperCase()
    || campo("Receptor", "Rfc").toUpperCase() !== esperado.receptor.toUpperCase()
    || campo("Pagos", "Version") !== "2.0" || !esUuid(esperado.factura)
    || !documentos.some(d => d.attributes.IdDocumento?.value.toUpperCase() === esperado.factura.toUpperCase())) invalido();
  if (esperado.sustituye && (campo("CfdiRelacionados", "TipoRelacion") !== "04" || relaciones.length !== 1
    || relaciones[0].attributes.UUID?.value.toUpperCase() !== esperado.sustituye.toUpperCase())) invalido();
}
