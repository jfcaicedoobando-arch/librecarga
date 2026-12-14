/**
 * Helpers puros de `useMutationWithFeedback`: normalización de query keys y de
 * descriptores optimistas. Sin React ni side-effects (uso interno del hook).
 */
import type { QueryKey } from "@tanstack/react-query";
import type { OptimisticUpdate } from "./mutationFeedbackTypes";

export function toKeyArray(k: QueryKey | QueryKey[] | undefined): QueryKey[] {
  if (!k) return [];
  // Una clave compuesta puede comenzar con un array sin ser una lista de claves.
  const keys: QueryKey[] = [];
  for (const key of k) {
    if (!Array.isArray(key)) return [k];
    keys.push(key);
  }
  return keys.length ? keys : [k];
}

export function toOptimisticArray<TVariables>(
  o: OptimisticUpdate<TVariables> | OptimisticUpdate<TVariables>[] | undefined,
): OptimisticUpdate<TVariables>[] {
  if (!o) return [];
  return Array.isArray(o) ? o : [o];
}

export function resolveKey<TVariables>(
  key: QueryKey | ((variables: TVariables) => QueryKey),
  variables: TVariables,
): QueryKey {
  return typeof key === "function" ? key(variables) : key;
}
