/**
 * Servicio Organization — listado de organizaciones activas (usado por super-admin).
 */
import { supabase } from "@/integrations/supabase/client";
import { leerTodasLasPaginas } from "@/lib/supabase/paginado";
import { CAP_LISTA } from "@/constants/queryCaps";

export interface OrganizationRow {
  id: string;
  nombre: string;
  rfc: string | null;
  logo_url: string | null;
  plan: string | null;
  activo: boolean | null;
}

const isNullableString = (value: unknown): value is string | null =>
  value === null || typeof value === "string";

function isOrganizationRow(row: unknown): row is OrganizationRow {
  if (!row || typeof row !== "object") return false;
  const r = row as Record<string, unknown>;
  return (
    typeof r.id === "string" &&
    typeof r.nombre === "string" &&
    isNullableString(r.rfc) &&
    isNullableString(r.logo_url) &&
    isNullableString(r.plan) &&
    (r.activo === null || typeof r.activo === "boolean")
  );
}

function parseOrganizationRows(data: unknown): OrganizationRow[] {
  if (!Array.isArray(data)) {
    throw new Error("Respuesta inválida al listar organizaciones activas");
  }
  const rows: OrganizationRow[] = [];
  for (const row of data) {
    if (!isOrganizationRow(row)) {
      throw new Error("Fila inválida de organización activa");
    }
    rows.push(row);
  }
  return rows;
}

export async function listActiveOrganizations(): Promise<OrganizationRow[]> {
  const data = await leerTodasLasPaginas("organizations.activas", (desde, hasta) => supabase
    .from("organizations")
    .select("id,nombre,rfc,logo_url,plan,activo")
    .eq("activo", true)
    .order("nombre").order("id").range(desde, hasta), { lote: CAP_LISTA });
  return parseOrganizationRows(data);
}

/**
 * Persiste en el servidor el tenant activo del super admin.
 *
 * Las funciones de agregación (`dashboard_summary`, `direccion_totales`,
 * `operaciones_stats`, etc.) resuelven la organización con `public.org_scope()`,
 * que lee esta selección. Sin este guardado el super admin recibiría los datos
 * de todas las organizaciones mezclados.
 */
export async function setSuperAdminOrg(organizationId: string | null): Promise<void> {
  // Generated `types.ts` types `p_org` as `string`, though the RPC accepts `null` to clear scope.
  const { error } = await supabase.rpc("set_super_admin_org", { p_org: organizationId as string });
  if (error) throw error;
}

/**
 * RG9 (Ola 3): lee el tenant activo que el super admin ya persistió en el
 * servidor (pudo elegirlo desde OTRO dispositivo/navegador). `org_scope()`
 * devuelve justo esa selección, o NULL si no hay ninguna.
 */
export async function getSuperAdminOrg(): Promise<string | null> {
  const { data, error } = await supabase.rpc("org_scope");
  if (error) throw error;
  return (data as string | null) ?? null;
}
