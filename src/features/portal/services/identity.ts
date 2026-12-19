import { supabase } from "@/integrations/supabase/client";
import { getSessionCacheGeneration } from "@/lib/auth/sessionCacheRegistry";
import { unwrap, unwrapOr } from "@/lib/supabase/response";

/**
 * Guards locales para los joins anidados de este archivo.
 *
 * Antes eran schemas zod, pero este módulo vive en el chunk inicial (lo usa el
 * layout del portal), así que importar `zod` aquí metía toda la librería al
 * arranque. Los shapes son de un solo campo de texto, así que un guard manual
 * valida exactamente lo mismo: si el campo no es texto, se devuelve `null` en
 * lugar de propagar un valor inesperado.
 */
function leerTextoDeJoin(valor: unknown, campo: "nombre" | "contacto"): string | null {
  if (!valor || typeof valor !== "object") return null;
  const bruto = (valor as Record<string, unknown>)[campo];
  return typeof bruto === "string" ? bruto : null;
}

const PORTAL_LIST_MAX = 500;

import type { PortalClientUser } from "../types/portal";
export type { PortalClientUser } from "../types/portal";

export async function fetchPortalClientUsers(): Promise<PortalClientUser[]> {
  const rows = await unwrapOr(
    supabase.from("client_users").select("*, clientes!client_users_cliente_id_fkey(nombre)").limit(PORTAL_LIST_MAX),
    [],
  );
  // SAFE-CAST: el select incluye todas las columnas más el embed `clientes`.
  return (rows as unknown as Array<Record<string, unknown>>).map((r) => ({
    ...r,
    cliente_id: typeof r.cliente_id === "string" ? r.cliente_id : "",
    cliente_nombre: leerTextoDeJoin(r.clientes ?? null, "nombre"),
  })) as PortalClientUser[];
}

let usuarioEnCurso: ReturnType<typeof supabase.auth.getUser> | undefined;
let generacion = -1;

// Compartir sólo peticiones simultáneas de la misma sesión, nunca una respuesta persistida.
async function usuarioPortal() {
  const actual = getSessionCacheGeneration();
  if (generacion !== actual || !usuarioEnCurso) {
    generacion = actual;
    usuarioEnCurso = supabase.auth.getUser();
  }
  const pendiente = usuarioEnCurso;
  try {
    const { data: { user }, error } = await pendiente;
    if (actual !== getSessionCacheGeneration()) return null;
    if (error) throw error;
    return user;
  } finally {
    if (pendiente === usuarioEnCurso) usuarioEnCurso = undefined;
  }
}

export async function fetchPortalClienteName(userId?: string): Promise<string | null> {
  const id = userId ?? (await usuarioPortal())?.id;
  if (!id) return null;
  const data = await unwrap(
    supabase
      .from("client_users")
      .select("cliente_id, clientes!client_users_cliente_id_fkey(nombre)")
      .eq("user_id", id)
      .limit(1)
      .maybeSingle(),
  );
  return leerTextoDeJoin(data?.clientes ?? null, "nombre");
}

/** UIB-10: nombre de la persona de contacto para el saludo del dashboard. */
export async function fetchPortalContactoNombre(userId?: string): Promise<string | null> {
  const id = userId ?? (await usuarioPortal())?.id;
  if (!id) return null;
  const data = await unwrap(
    supabase
      .from("client_users")
      .select("cliente_id, clientes!client_users_cliente_id_fkey(contacto)")
      .eq("user_id", id)
      .limit(1)
      .maybeSingle(),
  );
  return leerTextoDeJoin(data?.clientes ?? null, "contacto");
}

export async function fetchPortalOrgName(userId?: string): Promise<string | null> {
  const id = userId ?? (await usuarioPortal())?.id;
  if (!id) return null;
  const data = await unwrap(
    supabase
      .from("client_users")
      .select("organizations(nombre)")
      .eq("user_id", id)
      .limit(1)
      .maybeSingle(),
  );
  return leerTextoDeJoin(data?.organizations ?? null, "nombre");
}
