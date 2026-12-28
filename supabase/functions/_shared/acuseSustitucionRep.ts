import { nodos, seccion } from "./xmlConciliacionCfdi.ts";

// Se valida junto a la respuesta del proveedor (aceptada, motivo 01 y UUID sustituto).
// No basta con encontrar el UUID en una nota, un comentario o la firma del acuse.
export function correspondeAcuseRep(xml: string, original: string): boolean {
  if (xml.length > 2_000_000 || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(original)) return false;
  const texto = xml.replace(/<!--[\s\S]*?-->/g, "").trim().replace(/^<\?xml[^?]*\?>\s*/i, "");
  if (!/^<(?:[\w.-]+:)?Acuse[\s>]/i.test(texto) || !/<\/(?:[\w.-]+:)?Acuse\s*>$/i.test(texto)
    || /<!|<\?/.test(texto)) return false;
  try {
    const { contenido } = seccion(texto, "Acuse");
    const folio = nodos(contenido, "Folios").length ? seccion(contenido, "Folios").contenido : contenido;
    const uuid = seccion(folio, "UUID").contenido.trim().toUpperCase();
    return nodos(contenido, "UUID").length === 1 && uuid === original.toUpperCase();
  } catch {
    return false;
  }
}
