/**
 * EC-01 (auditoría v13.627.1) — Purga del caché de React Query al cambiar de
 * sesión. Las query keys de dominio (`embarques`, `cxp`, …) NO incluyen el
 * `organization_id`, así que en una pestaña compartida el siguiente usuario
 * podría ver datos del tenant saliente hasta que expire el `staleTime`.
 */
import { resetSessionCaches } from "./sessionCacheRegistry";
import type { QueryClient } from "@tanstack/react-query";

export function purgeSessionCache(queryClient: QueryClient): void {
  resetSessionCaches();
  queryClient.clear();
}

/**
 * ¿Debe purgarse el caché? Sólo cuando entra un usuario DISTINTO al previo
 * (cambio de sesión sin `signOut` explícito). Pura y testeable.
 */
export function debePurgarPorCambioDeUsuario(
  lastEvent: string | null | undefined,
  prevUserId: string | null,
  currentUserId: string | null,
): boolean {
  return (
    lastEvent === "SIGNED_IN" &&
    Boolean(currentUserId) &&
    Boolean(prevUserId) &&
    prevUserId !== currentUserId
  );
}

/**
 * Purga ante cierre de sesión remoto/expiración (`SIGNED_OUT`) o cuando inicia
 * sesión un usuario distinto al último autenticado en la pestaña (incluso si
 * hubo un `SIGNED_OUT` intermedio).
 */
export function debePurgarEstadoDeSesion(
  lastEvent: string | null | undefined,
  lastAuthenticatedUserId: string | null,
  currentUserId: string | null,
): boolean {
  if (lastEvent === "SIGNED_OUT") return true;
  return debePurgarPorCambioDeUsuario(lastEvent, lastAuthenticatedUserId, currentUserId);
}
