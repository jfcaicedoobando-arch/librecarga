/**
 * Helpers puros para `preview-transactional-email` — extraídos para testabilidad.
 */

import { timingSafeEqual } from "../_shared/timingSafe.ts";

/** Valida el header `Authorization: Bearer <apiKey>` contra el secreto del entorno. */
export function isAuthorized(authHeader: string | null, apiKey: string): boolean {
  if (!apiKey || !authHeader) return false;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) return false;
  return timingSafeEqual(match[1], apiKey);
}

/** Resuelve el subject de un template (string o función con previewData). */
export function resolveSubject(
  subject: string | ((data: Record<string, unknown>) => string),
  previewData: Record<string, unknown>,
): string {
  return typeof subject === 'function' ? subject(previewData) : subject
}
