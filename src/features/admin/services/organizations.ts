/**
 * CRUD y consultas de organizaciones para la consola super admin.
 */
import { supabase } from "@/integrations/supabase/client";
import { fromDb } from "@/lib/supabase/cast";
import { unwrap, run } from "@/lib/supabase/response";
import { leerTodasLasPaginas } from "@/lib/supabase/paginado";
import { registrarActividad } from "@/services/bitacora/registrar";
import { CAP_LISTA } from "@/constants/queryCaps";

export interface OrgRow {
  id: string;
  nombre: string;
  rfc: string;
  plan: string;
  activo: boolean;
  created_at: string;
}

export async function fetchAdminOrganizations(): Promise<OrgRow[]> {
  const data = await leerTodasLasPaginas("admin.organizations", (desde, hasta) =>
    supabase.from("organizations").select("*").order("nombre").order("id").range(desde, hasta), { lote: CAP_LISTA });
  return fromDb<OrgRow[]>(data);
}

export async function fetchOrganizationsList() {
  return leerTodasLasPaginas("admin.organizationsList", (desde, hasta) =>
    supabase.from("organizations").select("id, nombre").order("nombre").order("id").range(desde, hasta), { lote: CAP_LISTA });
}

/**
 * v13.301.51 — Fase 2 multi-tenant: aprovisiona una organización mediante la
 * RPC `provision_organization`, que sólo acepta super_admin y crea el vínculo
 * inicial `organization_members` (rol `admin`) para el owner indicado.
 */
export async function createOrganization(input: {
  nombre: string;
  rfc: string;
  ownerUserId: string;
}): Promise<string> {
  const { data, error } = await supabase.rpc("provision_organization", {
    p_nombre: input.nombre,
    p_rfc: input.rfc,
    p_owner_user_id: input.ownerUserId,
  });
  if (error) throw error;
  await registrarActividad({
    modulo: "usuarios",
    accion: "Creó organización",
    entidadId: data as string,
    entidadNombre: input.nombre,
    detalles: { rfc: input.rfc },
  });
  return data as string;
}

export async function fetchAdminOrganization(id: string) {
  return unwrap(
    supabase.from("organizations").select("*").eq("id", id).single(),
  );
}

export async function updateAdminOrganization(
  id: string,
  payload: { nombre: string; rfc: string; plan: string },
): Promise<void> {
  await run(supabase.from("organizations").update(payload).eq("id", id));
  await registrarActividad({
    modulo: "usuarios",
    accion: "Editó organización",
    entidadId: id,
    entidadNombre: payload.nombre,
    detalles: { rfc: payload.rfc, plan: payload.plan },
  });
}

export async function establecerOrganizacionActiva(id: string, activo: boolean): Promise<void> {
  await run(supabase.from("organizations").update({ activo }).eq("id", id));
  await registrarActividad({
    modulo: "usuarios",
    accion: activo ? "Activó organización" : "Desactivó organización",
    entidadId: id,
  });
}

export async function deleteOrganization(id: string): Promise<void> {
  const { error } = await supabase.rpc("eliminar_organizacion_vacia", { p_org_id: id });
  if (error) throw error;
}
