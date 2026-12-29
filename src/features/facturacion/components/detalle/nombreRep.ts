/** Conserva el folio fiscal tal cual cuando la serie ya identifica el REP. */
export function nombreRep(folio: string): string {
  const valor = folio.trim();
  if (!valor) return "REP";
  return /^REP/i.test(valor) ? valor : "REP " + valor;
}

export function foliosRep(original: string, sustituto?: string | null): string {
  return nombreRep(original) + (sustituto ? " → " + sustituto : "");
}
