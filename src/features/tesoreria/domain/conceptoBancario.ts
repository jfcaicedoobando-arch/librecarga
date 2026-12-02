const UUID_REGEX = /\s*[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;

/**
 * Oculta UUIDs internos en conceptos bancarios visibles (p. ej. "Devolución de anticipo <uuid>").
 */
export function limpiarConceptoBancario(concepto: string | null | undefined): string {
  if (!concepto) return "";
  const limpio = concepto.replace(UUID_REGEX, "").replace(/\s+[-·:]\s*$/, "").replace(/\s{2,}/g, " ").trim();
  return limpio || concepto.trim();
}
