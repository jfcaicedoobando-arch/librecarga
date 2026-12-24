import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFRawStream, PDFString, type PDFPage } from "pdf-lib";
import { evidenciaTextoPdf } from "./cotejoTextoPdf.ts";

const MAX_FLUJO = 2 * 1024 * 1024;
const MAX_TOTAL = 16 * 1024 * 1024;
const noDisponible = () => new Error("No se puede cotejar este formato de PDF.");

async function contenido(flujo: PDFRawStream, limite: number) {
  const filtro = flujo.dict.lookup(PDFName.of("Filter"));
  const bytes = flujo.getContents();
  if (!filtro && bytes.length <= limite) return bytes;
  if (filtro?.toString() !== "/FlateDecode" || flujo.dict.has(PDFName.of("DecodeParms"))) throw noDisponible();
  // Comprobar durante la expansión, sin materializar un flujo de tamaño arbitrario.
  const lector = new Blob([Uint8Array.from(bytes)]).stream().pipeThrough(new DecompressionStream("deflate")).getReader();
  const trozos: Uint8Array[] = [];
  let largo = 0;
  for (;;) {
    const { done, value } = await lector.read();
    if (done) break;
    largo += value.length;
    if (largo > limite) { await lector.cancel(); throw noDisponible(); }
    trozos.push(value);
  }
  const datos = new Uint8Array(largo);
  let cursor = 0;
  for (const trozo of trozos) { datos.set(trozo, cursor); cursor += trozo.length; }
  return datos;
}

function fuentes(pagina: PDFPage) {
  const fonts = pagina.node.Resources()?.lookupMaybe(PDFName.of("Font"), PDFDict);
  const validas = new Set<string>();
  if (!fonts) return validas;
  for (const nombre of fonts.keys()) {
    const fuente = fonts.lookupMaybe(nombre, PDFDict);
    if (!fuente || fuente.has(PDFName.of("ToUnicode"))) continue;
    const tipo = fuente.lookup(PDFName.of("Subtype"))?.toString();
    const encoding = fuente.lookup(PDFName.of("Encoding"))?.toString();
    if ((tipo === "/Type1" || tipo === "/TrueType") && encoding === "/WinAnsiEncoding") {
      validas.add(nombre.toString());
    }
  }
  return validas;
}

function decodificar(token: string) {
  const valor = token.slice(1, -1);
  const bytes = token.startsWith("(") ? PDFString.of(valor).asBytes() : PDFHexString.of(valor.replace(/\s/g, "")).asBytes();
  return new TextDecoder("windows-1252").decode(bytes);
}

function* operadores(texto: string) {
  const tokens = /[\s\0]+|%[^\r\n]*|\/[a-zA-Z0-9_.+-]+|\((?:\\[\s\S]|[^()\\])*\)|<[\da-fA-F\s]+>|\[|\]|[^\s\0/()<>[\]%]+/gy;
  let grupo = false;
  let args: string[] = [];
  while (tokens.lastIndex < texto.length) {
    const t = tokens.exec(texto)?.[0];
    if (!t || t.length > 16384) throw noDisponible();
    if (/^[\s\0%]/.test(t)) continue;
    if (t === "[") { if (grupo) throw noDisponible(); grupo = true; continue; }
    if (t === "]") { grupo = false; continue; }
    if (/^[(</]|^[+\d.-]/.test(t)) {
      if (args.length > 1024) throw noDisponible();
      args.push(t);
      continue;
    }
    if (grupo || t === "BI") throw noDisponible();
    yield { t, args };
    args = [];
  }
}

// Sólo operadores de texto con codificación conocida. No procesar formularios, imágenes,
// acciones, diccionarios ni operandos ambiguos como si fueran palabras del estado.
function extraer(texto: string, fuentes: Set<string>) {
  const filas: string[] = [];
  let fuente = "", visible = true, bloque = false;
  for (const { t, args } of operadores(texto)) {
    if (t === "BT") { bloque = true; fuente = ""; }
    if (t === "ET") bloque = false;
    if (t === "Tf") fuente = args[0];
    if (t === "Tr") visible = args[0] === "0";
    if ((t === "Tj" || t === "TJ" || t === "'") && bloque && visible && fuentes.has(fuente)) {
      const fragmentos = args.map(a => {
        if (a.startsWith("(") || a.startsWith("<")) return decodificar(a);
        if (t !== "TJ" || !Number.isFinite(Number(a))) throw noDisponible();
        return Number(a) <= -200 ? " " : "";
      });
      const fila = fragmentos.join("").trim();
      if (fila) filas.push(fila);
    }
  }
  return filas;
}

async function textoSimple(bytes: ArrayBuffer) {
  if (!bytes.byteLength || bytes.byteLength > 10 * 1024 * 1024) throw noDisponible();
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: true });
  const paginas = pdf.getPages();
  if (!paginas.length || paginas.length > 500) throw noDisponible();
  const textos: string[][] = [];
  let total = 0, filas = 0;
  for (const pagina of paginas) {
    const fuentesPagina = fuentes(pagina);
    const flujos = pagina.node.Contents();
    const lineas: string[] = [];
    if (flujos && fuentesPagina.size) {
      const partes = flujos instanceof PDFArray ? flujos.asArray() : [flujos];
      if (partes.length > 256) throw noDisponible();
      for (const parte of partes) {
        const dato = pdf.context.lookup(parte);
        if (!(dato instanceof PDFRawStream)) throw noDisponible();
        const bruto = await contenido(dato, Math.min(MAX_FLUJO, MAX_TOTAL - total));
        total += bruto.length;
        // Conservar un carácter por byte para interpretar escapes PDF después de tokenizar.
        let texto = "";
        for (let i = 0; i < bruto.length; i += 8192) texto += String.fromCharCode(...bruto.subarray(i, i + 8192));
        let parteTexto: string[];
        try { parteTexto = extraer(texto, fuentesPagina); }
        catch {
          lineas.length = 0;
          break;
        }
        filas += parteTexto.length;
        if (filas > 50000) throw noDisponible();
        lineas.push(...parteTexto);
      }
    }
    textos.push(lineas);
  }
  return textos;
}

export async function obtenerTextoEstadoPdf(bytes: ArrayBuffer, compararConcepto?: (texto: string, indice: number) => void) {
  const textos = await textoSimple(bytes);
  const evidencia = evidenciaTextoPdf(textos);
  if (!evidencia.movimientos.length && evidencia.campos.length < 9) {
    const { leerTextoPosicionado } = await import("./textoPosicionadoPdf.ts");
    const paginas = await leerTextoPosicionado(bytes);
    if (paginas) {
      const { evidenciaBbva } = await import("./bbvaEstadoPdf.ts");
      const bbva = evidenciaBbva(paginas, compararConcepto);
      if (bbva) return bbva;
      const { evidenciaBase } = await import("./baseEstadoPdf.ts");
      const base = evidenciaBase(paginas, compararConcepto);
      if (base) return base;
    }
  }
  return compararConcepto ? evidenciaTextoPdf(textos, compararConcepto) : evidencia;
}
