const MAX_ARCHIVO = 256 * 1024;
const MAX_TOTAL = 1024 * 1024;

export function validarArchivosRep(archivos: readonly File[]): string | null {
  if (archivos.length < 2 || archivos.length > 12) return "Selecciona entre 2 y 12 XML en una sola selección.";
  if (archivos.some(f => !/\.xml$/i.test(f.name) || !f.size)) return "Selecciona únicamente archivos XML con contenido.";
  if (archivos.some(f => f.size > MAX_ARCHIVO)) return "Cada XML debe pesar como máximo 256 KiB.";
  if (archivos.reduce((total, f) => total + f.size, 0) > MAX_TOTAL) return "El conjunto de XML supera 1 MiB.";
  return null;
}

export async function leerXmlRep(archivos: readonly File[]): Promise<string[] | null> {
  if (validarArchivosRep(archivos)) return null;
  // Conservar BOM, saltos de línea y espacios para reutilizar exactamente los mismos XML.
  const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  try {
    const xmls = await Promise.all(archivos.map(async f => utf8.decode(await f.arrayBuffer())));
    if (xmls.some(xml => !/^\s*</.test(xml)) || new Set(xmls).size !== xmls.length) return null;
    return xmls;
  } catch {
    return null;
  }
}
