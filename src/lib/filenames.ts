/**
 * Normaliza el nombre de la organización: sin acentos, sin caracteres
 * inseguros, guiones bajos en lugar de espacios. Máx 40 chars.
 */
export function slugifyOrg(nombre: string | null | undefined): string {
  const s = (nombre ?? "")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
  return s || "org";
}
