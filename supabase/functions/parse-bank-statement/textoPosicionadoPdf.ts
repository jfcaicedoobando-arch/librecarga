import { getDocument, type PDFDocumentProxy } from "unpdf/pdfjs";

export type Texto = { x: number; fin: number; y: number; texto: string };
export type Fila = { y: number; textos: Texto[] };
export type Pagina = { numero: number; filas: Fila[] };

const carta = [0, 0, 612, 792];

function agrupar(textos: Texto[]) {
  const filas: Fila[] = [];
  for (const celda of textos.sort((a, b) => b.y - a.y)) {
    const ultima = filas.at(-1);
    if (ultima && Math.abs(ultima.y - celda.y) <= 2.2) ultima.textos.push(celda);
    else filas.push({ y: celda.y, textos: [celda] });
  }
  for (const fila of filas) fila.textos.sort((a, b) => a.x - b.x);
  return filas;
}

async function leerPaginas(pdf: PDFDocumentProxy) {
  if (!pdf.numPages || pdf.numPages > 500) return null;
  const paginas: Pagina[] = [];
  let elementos = 0;
  for (let numero = 1; numero <= pdf.numPages; numero++) {
    const pagina = await pdf.getPage(numero);
    if (pagina.rotate !== 0 || pagina.view.some((v, i) => Math.abs(v - carta[i]) > 0.5)) return null;
    const contenido = await pagina.getTextContent();
    elementos += contenido.items.length;
    if (elementos > 50000) return null;
    const textos = contenido.items.flatMap(t => "str" in t && t.str.trim()
      ? [{ x: t.transform[4], y: t.transform[5], fin: t.transform[4] + t.width, texto: t.str.trim() }] : []);
    paginas.push({ numero, filas: agrupar(textos) });
    pagina.cleanup();
  }
  return paginas;
}

export async function leerTextoPosicionado(bytes: ArrayBuffer) {
  // Sólo se obtiene texto posicionado. No se renderizan imágenes ni se ejecutan acciones del PDF.
  const tarea = getDocument({ data: new Uint8Array(bytes.slice(0)), stopAtErrors: true,
    useSystemFonts: false, disableFontFace: true, verbosity: 0 });
  try {
    return await leerPaginas(await tarea.promise);
  } catch {
    return null;
  } finally {
    await tarea.destroy().catch(() => undefined);
  }
}
