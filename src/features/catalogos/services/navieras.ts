/**
 * CRUD del catálogo de navieras.
 */
import { supabase } from "@/integrations/supabase/client";
import { fromDb } from "@/lib/supabase/cast";
import { unwrap, run } from "@/lib/supabase/response";
import { leerTodasLasPaginas } from "@/lib/supabase/paginado";
import { registrarActividad } from "@/services/bitacora/registrar";
import { LIMITE_CATALOGOS, type Naviera, type NavieraPayload } from "./catalogosTypes";
import { fetchDesactivadosOrg, setActivoOrg } from "./catalogoOrgVisibilidad";

export async function fetchNavieras(includeInactive = false): Promise<Naviera[]> {
  const rows = fromDb<Naviera[]>(await leerTodasLasPaginas("catalogos.navieras", (desde, hasta) => {
    let query = supabase.from("navieras").select("*").order("name").order("id");
    if (!includeInactive) query = query.eq("activo", true);
    return query.range(desde, hasta);
  }, { lote: LIMITE_CATALOGOS }));
  const apagados = await fetchDesactivadosOrg("navieras");
  if (!includeInactive) return rows.filter((r) => !apagados.has(r.id));
  return rows.map((r) => ({ ...r, activoOrg: r.activo && !apagados.has(r.id) }));
}

/** P2-1: devuelve el id creado para que el alta rápida lo seleccione. */
export async function insertNaviera(input: NavieraPayload): Promise<{ id: string }> {
  return await unwrap(supabase.from("navieras").insert(input).select("id").single());
}

/** Enciende/apaga la naviera SÓLO para la empresa activa (el catálogo es global). */
export async function setNavieraActivo(id: string, activo: boolean): Promise<void> {
  await setActivoOrg("navieras", id, activo);
}

export async function deleteNaviera(id: string): Promise<void> {
  await run(supabase.from("navieras").delete().eq("id", id));
}

/**
 * Q-13: edición de código/nombre de una naviera desde el catálogo admin.
 * NOTA: alta/activación/baja de navieras, puertos y tipos de contenedor ya
 * se registran en bitácora desde `createCatalogHooks` (hook compartido); no
 * se duplica aquí. `updateNaviera` no pasa por ese hook, así que se registra.
 */
export async function updateNaviera(id: string, input: NavieraPayload): Promise<void> {
  await run(supabase.from("navieras").update(input).eq("id", id));
  await registrarActividad({
    modulo: "catalogos",
    accion: "editar_navieras",
    entidadId: id,
    entidadNombre: input.name,
    detalles: { code: input.code, tracking_url_template: input.tracking_url_template ?? null },
  });
}
