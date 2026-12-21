import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";

const item = z.object({
  id: z.string(),
  user_id: z.string(),
  rol_actual: z.enum(["admin", "operador", "viewer"]),
  rol_propuesto: z.enum(["admin_org", "coordinador_logistico", "customer_service"]),
  organization_id: z.string().optional(),
  organizacion: z.string().nullish(),
});
const conteo = z.number().int().nonnegative();
const vistaPrevia = z.object({
  total_afectados: conteo,
  organization_members: z.array(item),
  user_roles: z.array(item),
  mapa: z.record(z.string(), z.string()),
});
const cambios = z.object({
  admin_a_admin_org: conteo,
  operador_a_coordinador_logistico: conteo,
  viewer_a_customer_service: conteo,
});
const resultado = z.object({
  ejecutado_at: z.string(),
  total_migrados: conteo,
  organization_members: cambios,
  user_roles: cambios,
});

export type MigrarRolesLegacyItem = z.infer<typeof item>;
export type MigrarRolesLegacyDryRun = z.infer<typeof vistaPrevia>;
export type MigrarRolesLegacyResult = z.infer<typeof resultado>;

export async function migrarRolesLegacyDryRun(): Promise<MigrarRolesLegacyDryRun> {
  const { data, error } = await supabase.rpc("migrar_roles_legacy_dry_run");
  if (error) throw error;
  return vistaPrevia.parse(data);
}

export async function migrarRolesLegacyEjecutar(): Promise<MigrarRolesLegacyResult> {
  const { data, error } = await supabase.rpc("migrar_roles_legacy_ejecutar");
  if (error) throw error;
  return resultado.parse(data);
}
