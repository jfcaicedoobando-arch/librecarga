import { SaxesParser } from "npm:saxes@6.0.0";
import { esUuid } from "../uuid.ts";
import { ErrorAgrupado, exigir } from "./contrato.ts";

const cfdi = "http://www.sat.gob.mx/cfd/4";
const pagos = "http://www.sat.gob.mx/Pagos20";
const timbre = "http://www.sat.gob.mx/TimbreFiscalDigital";
type Nodo = { nombre: string; a: Record<string, string>; hijos: Nodo[] };

export function todos(n: Nodo, nombre: string) {
  return n.hijos.filter(h => h.nombre === nombre);
}
export function uno(n: Nodo, nombre: string) {
  const lista = todos(n, nombre);
  exigir(lista.length === 1);
  return lista[0];
}
export function solo(n: Nodo, ...permitidos: string[]) {
  exigir(n.hijos.every(h => permitidos.includes(h.nombre)));
}
export function clave(valor: string) {
  exigir(esUuid(valor) && !/^0{8}-(?:0{4}-){3}0{12}$/.test(valor));
  return valor.toLowerCase();
}

/** Sólo campos sin prefijo del nodo correcto. No resolver entidades externas ni buscar datos en addendas. */
export function abrir(xml: string, ambiente: string) {
  const falla = (): never => { throw new ErrorAgrupado("DOCUMENTOS"); };
  const parser = new SaxesParser({ xmlns: true });
  const doc: Nodo = { nombre: "", a: {}, hijos: [] };
  const pila = [doc];
  let cantidad = 0;
  parser.on("doctype", falla);
  parser.on("processinginstruction", falla);
  parser.on("error", falla);
  parser.on("opentag", t => {
    exigir(++cantidad <= 4096 && pila.length <= 24);
    const padre = pila[pila.length - 1];
    const ns = t.local === "TimbreFiscalDigital" ? timbre :
      t.local === "Pagos" || pila.some(p => p.nombre === "Pagos") ? pagos : cfdi;
    exigir(t.uri === ns);
    const a: Record<string, string> = Object.create(null);
    for (const attr of Object.values(t.attributes)) if (!attr.prefix) a[attr.local] = attr.value;
    const nodo = { nombre: t.local, a, hijos: [] };
    padre.hijos.push(nodo);
    pila.push(nodo);
  });
  parser.on("closetag", () => { pila.pop(); });
  parser.write(xml).close();
  const raiz = uno(doc, "Comprobante");
  const r = raiz.a;
  const complemento = uno(raiz, "Complemento");
  solo(complemento, ...(r.TipoDeComprobante === "P" ? ["Pagos"] : []), "TimbreFiscalDigital");
  const t = uno(complemento, "TimbreFiscalDigital").a;
  exigir(r.Version === "4.0" && t.Version === "1.1" && t.SelloCFD === r.Sello && !!r.Sello?.trim()
    && !!t.SelloSAT?.trim() && !!t.FechaTimbrado?.trim());
  for (const cert of [r.NoCertificado, t.NoCertificadoSAT]) {
    exigir(/^\d{20}$/.test(cert) && (ambiente !== "live" || !/^[23]0001000000/.test(cert)));
  }
  const emisor = uno(raiz, "Emisor").a.Rfc;
  const receptor = uno(raiz, "Receptor").a;
  exigir(!!emisor && !!receptor.Rfc && emisor !== receptor.Rfc);
  return { raiz, r, complemento, uuid: clave(t.UUID), emisor, receptor };
}

// El encabezado y los importes aplicados deben poder expresarse en centavos exactos.
// No se acepta notación exponencial ni se redondean diferencias del depósito.
export function centavos(valor: string) {
  exigir(typeof valor === "string" && /^\d{1,11}(?:\.\d{1,2}0{0,4})?$/.test(valor));
  const [entero, decimal = ""] = valor.split(".");
  return Number(entero) * 100 + Number(decimal.padEnd(2, "0").slice(0, 2));
}
export const iva16 = (base: number) => Math.floor((base * 16 + 50) / 100);

export function traslado(n: Nodo, sufijo: "" | "DR" | "P", base: number, iva: number) {
  const imp = uno(n, "Impuestos" + sufijo);
  solo(imp, "Traslados" + sufijo);
  const traslados = uno(imp, "Traslados" + sufijo);
  solo(traslados, "Traslado" + sufijo);
  const t = uno(traslados, "Traslado" + sufijo).a;
  exigir(t["Impuesto" + sufijo] === "002" && t["TipoFactor" + sufijo] === "Tasa"
    && /^0\.160{0,4}$/.test(t["TasaOCuota" + sufijo]) && centavos(t["Base" + sufijo]) === base
    && centavos(t["Importe" + sufijo]) === iva && iva === iva16(base));
  if (!sufijo) {
    exigir(centavos(imp.a.TotalImpuestosTrasladados) === iva && !imp.a.TotalImpuestosRetenidos);
  }
}
