/**
 * Búsqueda global (Ctrl+K) vía RPC `busqueda_global` y firma de URLs de
 * documentos del bucket `documentos`.
 */
import { supabase } from "@/integrations/supabase/client";
import { organizacionEsperada } from "@/lib/auth/organizacionEsperada";
import { classifyError } from "@/lib/observability/classifyError";
import { logger } from "@/lib/observability/logger";

export interface GlobalSearchRpcRow {
  id: string;
  label: string;
  sublabel: string;
  tipo: string;
  url: string;
}

function reintentarLectura(error: unknown): boolean {
  return classifyError(error).kind === "network" &&
    (error as { name?: string })?.name !== "AbortError" &&
    globalThis.navigator?.onLine !== false;
}

export async function buscarGlobal(
  termino: string,
  limite = 5,
  signal?: AbortSignal,
): Promise<GlobalSearchRpcRow[]> {
  if (!termino.trim() || signal?.aborted) return [];
  const org = organizacionEsperada();
  if (org.plataforma && !org.id) return [];
  const leer = async () => {
    const query = org.plataforma && org.id
      ? supabase.rpc("busqueda_global_en_org", { p_org: org.id, termino, limite })
      : supabase.rpc("busqueda_global", { termino, limite });
    return signal && typeof query?.abortSignal === "function" ? query.abortSignal(signal) : query;
  };
  // Lectura idempotente. Una nueva búsqueda o cambio de organización invalida el reintento.
  let result = await leer();
  if (signal?.aborted) return [];
  org.comprobar(result.error);
  if (reintentarLectura(result.error)) {
    await new Promise((resolve) => setTimeout(resolve, 300));
    if (signal?.aborted) return [];
    org.comprobar();
    result = await leer();
    if (signal?.aborted) return [];
    org.comprobar(result.error);
  }
  const { data, error } = result;
  if (error) {
    // El ámbito es el módulo; el error va como dato para que Sentry reciba su
    // mensaje y código reales (antes llegaba como `[object Object]`).
    logger.error("busqueda_global", error);
    throw error;
  }

  return data ?? [];
}

/** Crea una signed URL para un documento del bucket `documentos`. */
export async function createDocumentoSignedUrl(
  archivo: string,
  expiresInSeconds = 300,
): Promise<string> {
  const { data, error } = await supabase.storage
    .from("documentos")
    .createSignedUrl(archivo, expiresInSeconds);
  if (error) throw error;
  return data.signedUrl;
}
