/**
 * Helpers para consultas Supabase con filtros `.in(...)` sobre listas grandes.
 *
 * PostgREST envía el filtro en la URL: con cientos de UUIDs la petición
 * revienta el límite de longitud (HTTP 414) o degrada el plan de consulta.
 * Estos helpers parten la lista en lotes y agregan los resultados.
 */

import { mapWithConcurrency } from "@/lib/async/mapWithConcurrency";

/** Tamaño máximo de IDs por petición. 200 UUIDs ≈ 7.4 KB de URL. */
export const IN_CHUNK_SIZE = 200;
const CHUNK_CONCURRENCY = 5;

/** Parte una lista en lotes de `size` elementos (sin duplicados). */
export function chunkIds<T>(ids: readonly T[], size: number = IN_CHUNK_SIZE): T[][] {
  if (!Number.isFinite(size) || size < 1) {
    throw new RangeError("chunkIds: size debe ser >= 1");
  }
  const step = Math.floor(size);
  const unicos = Array.from(new Set(ids));
  if (unicos.length === 0) return [];
  const lotes: T[][] = [];
  for (let i = 0; i < unicos.length; i += step) {
    lotes.push(unicos.slice(i, i + step));
  }
  return lotes;
}

/**
 * Ejecuta `fetcher` por lote y concatena las filas resultantes.
 * Devuelve `[]` cuando no hay IDs (evita una consulta inútil).
 */
export async function fetchInChunks<TId, TRow>(
  ids: readonly TId[],
  fetcher: (lote: TId[]) => Promise<TRow[]>,
  size: number = IN_CHUNK_SIZE,
): Promise<TRow[]> {
  const lotes = chunkIds(ids, size);
  if (lotes.length === 0) return [];
  const { ok, errores } = await mapWithConcurrency(lotes, CHUNK_CONCURRENCY, fetcher);
  if (errores.length > 0) throw errores[0].error;
  return ok.flatMap((r) => r.value);
}

/**
 * Ejecuta `counter` por lote y suma los conteos.
 * Devuelve `0` cuando no hay IDs (evita una consulta inútil).
 */
export async function countInChunks<TId>(
  ids: readonly TId[],
  counter: (lote: TId[]) => Promise<number>,
  size: number = IN_CHUNK_SIZE,
): Promise<number> {
  const lotes = chunkIds(ids, size);
  if (lotes.length === 0) return 0;
  const { ok, errores } = await mapWithConcurrency(lotes, CHUNK_CONCURRENCY, counter);
  if (errores.length > 0) throw errores[0].error;
  return ok.reduce((acc, r) => acc + r.value, 0);
}
