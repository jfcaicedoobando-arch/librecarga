/**
 * True cuando el correo tiene forma válida (usuario@dominio.tld).
 *
 * Promovido a `src/lib/validation/` para compartir entre Cliente y CRM
 * sin cruzar fronteras de features.
 */
export function emailLooksValid(email: string): boolean {
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim());
}
