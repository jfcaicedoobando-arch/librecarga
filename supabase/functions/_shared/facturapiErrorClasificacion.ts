/**
 * Clasificación de respuestas de error HTTP/red de FacturAPI para proteger
 * claims `PENDING:<uuid>` y solicitudes de cancelación ante fallos inciertos.
 */
import { esIdempotencyKeyEnUso, type ErrorDetailLike } from "./timbradoPendiente.ts";

const STATUS_RECHAZO_DEFINITIVO = new Set([400, 401, 403, 422, 429]);

/**
 * Devuelve `true` sólo cuando la respuesta HTTP de FacturAPI garantiza que
 * el CFDI NO se timbró (errores de validación/auth/rate-limit antes de emitir),
 * por lo que es seguro liberar el claim `PENDING:` para reintentar.
 *
 * Fallos 5xx, 408 o errores de red (`status === 0`) devuelven `false` para
 * conservar el claim hasta reconciliar con `facturapi-recuperar-claim`.
 */
export function esRechazoDefinitivoPreTimbrado(
  status: number,
  detail?: (ErrorDetailLike & { status?: number }) | null,
): boolean {
  if (detail && esIdempotencyKeyEnUso(detail, status)) return false;
  return STATUS_RECHAZO_DEFINITIVO.has(status);
}

/**
 * Devuelve `true` cuando un error en cancelación pudo ocurrir después de enviar
 * la petición al PAC (5xx, 408 o fallo de red `status === 0`), requiriendo
 * marcar verificación en background antes de permitir otro intento.
 */
export function esFalloCancelacionIncierto(status: number): boolean {
  return status === 0 || status === 408 || status >= 500;
}
