import type { SupabaseClient } from "npm:@supabase/supabase-js@2.120.1";
import { requireResult, SyncError } from "./client.ts";

const management = new Set(["connect", "pause", "resume", "revoke", "seed", "seed-month"]);

export async function isPlatformAdmin(db: SupabaseClient, userId: string) {
  return !!requireResult(
    await db.from("user_roles").select("role").eq("user_id", userId).eq("role", "super_admin").maybeSingle(),
  );
}

// Este puente separa los roles de plataforma del mandatario del cliente.
// authorizeOrgRole admite super_admin para otros módulos y no aplica aquí.
export async function customerAccess(
  db: SupabaseClient,
  anonClient: SupabaseClient,
  userId: string,
  org: string,
  action: string,
) {
  if (await isPlatformAdmin(db, userId)) throw new SyncError("Usa el panel de integraciones.", 403);
  if (!org || requireResult(await anonClient.rpc("org_scope")) !== org) {
    throw new SyncError("Organización inválida.", 403);
  }
  const member = requireResult(
    await db.from("organization_members").select("role").eq("user_id", userId).eq("organization_id", org)
      .maybeSingle(),
  );
  const canManage = member?.role === "admin" || member?.role === "admin_org";
  // La RPC vuelve a validar el rol y limita la consulta a embarques asignados.
  if (["exceptions", "exception-action"].includes(action) &&
    ["operador", "coordinador_logistico", "gerente_operaciones"].includes(member?.role)) return false;
  if (!canManage && (management.has(action) || member?.role !== "contador")) {
    throw new SyncError("Requiere permisos de contabilidad.", 403);
  }
  return canManage;
}
