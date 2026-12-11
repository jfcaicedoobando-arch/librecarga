import type { SupabaseClient } from "npm:@supabase/supabase-js@2.119.2";

/** Un listado parcial no permite comprobar correos duplicados antes de invitar. */
export async function miembrosDirectorio(adminClient: SupabaseClient, orgId: string): Promise<Set<string>> {
  const ids = new Set<string>();
  const lote = 1000;
  for (let desde = 0; desde <= 20000; desde += lote) {
    const { data, error } = await adminClient.from("organization_members")
      .select("user_id")
      .eq("organization_id", orgId)
      .order("user_id")
      .range(desde, desde + lote - 1);
    if (error) throw error;
    if (!data || (desde === 20000 && data.length)) throw new Error("Directorio incompleto");
    for (const fila of data) {
      if (!fila.user_id || ids.has(fila.user_id)) throw new Error("Membresías inconsistentes");
      ids.add(fila.user_id);
    }
    if (data.length < lote) return ids;
  }
  throw new Error("Directorio incompleto");
}
