/**
 * CRUD del catálogo de tipos de contenedor.
 *
 * P1 (2026-09-02): la lista de ACTIVOS se deduplica por clave semántica
 * canónica para que los selectores no muestren dos opciones idénticas con IDs
 * distintos. No se borra nada: cada opción conserva `idsEquivalentes`.
 */
import { supabase } from "@/integrations/supabase/client";
import { fromDb } from "@/lib/supabase/cast";
import { run } from "@/lib/supabase/response";
import { leerTodasLasPaginas } from "@/lib/supabase/paginado";
import { LIMITE_CATALOGOS, type TipoContenedor } from "./catalogosTypes";
import { fetchDesactivadosOrg, setActivoOrg } from "./catalogoOrgVisibilidad";
import {
  dedupeTiposContenedor,
  type TipoContenedorCanonico,
} from "@/features/catalogos/utils/tiposContenedorCanonico";

export async function fetchTiposContenedor(
  includeInactive = false,
): Promise<TipoContenedorCanonico[]> {
  const rows = fromDb<TipoContenedor[]>(await leerTodasLasPaginas("catalogos.tipos_contenedor", (desde, hasta) => {
    let query = supabase.from("tipos_contenedor").select("*").order("name").order("id");
    if (!includeInactive) query = query.eq("activo", true);
    return query.range(desde, hasta);
  }, { lote: LIMITE_CATALOGOS }));
  const apagados = await fetchDesactivadosOrg("tipos_contenedor");
  // La vista de administración debe seguir viendo TODOS los registros (para
  // poder desactivar el duplicado); sólo la lista de selección se colapsa.
  if (includeInactive) {
    return rows.map((r) => ({
      ...r,
      idsEquivalentes: [r.id],
      activoOrg: r.activo && !apagados.has(r.id),
    }));
  }
  return dedupeTiposContenedor(rows.filter((r) => !apagados.has(r.id)));
}

export async function insertTipoContenedor(input: { code: string; name: string }): Promise<void> {
  await run(supabase.from("tipos_contenedor").insert(input));
}

/** Enciende/apaga el tipo SÓLO para la empresa activa (el catálogo es global). */
export async function setTipoContenedorActivo(id: string, activo: boolean): Promise<void> {
  await setActivoOrg("tipos_contenedor", id, activo);
}

export async function deleteTipoContenedor(id: string): Promise<void> {
  await run(supabase.from("tipos_contenedor").delete().eq("id", id));
}
