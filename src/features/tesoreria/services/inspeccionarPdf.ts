import { MAX_PAGINAS_PDF } from "../domain/estadoPdf";

function bytes(archivo: File): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(new Error("No se pudo abrir el archivo."));
    reader.readAsArrayBuffer(archivo);
  });
}

// Sólo estructura física. El operador coteja el titular, la cuenta y el periodo antes de compartir.
export async function inspeccionarPdf(archivo: File) {
  if (!archivo.size || archivo.size > 10 * 1024 * 1024 || !/\.pdf$/i.test(archivo.name))
    return { error: "Selecciona un PDF de hasta 10 MB." };
  try {
    const data = await bytes(archivo);
    const inicio = String.fromCharCode(...data.subarray(0, 5));
    const fin = String.fromCharCode(...data.slice(-1024));
    if (inicio !== "%PDF-" || !/%%EOF\s*$/.test(fin)) return { error: "El PDF está incompleto o dañado." };
    const { PDFDocument } = await import("pdf-lib");
    const pdf = await PDFDocument.load(data, { updateMetadata: false, throwOnInvalidObject: true });
    const pages = pdf.getPages().length;
    if (!pages || pages > MAX_PAGINAS_PDF)
      return { error: "El PDF debe tener entre 1 y " + MAX_PAGINAS_PDF + " páginas." };
    return { pages };
  } catch {
    return { error: "No se pudo abrir el PDF. Verifica el archivo o consigue una copia sin contraseña." };
  }
}
