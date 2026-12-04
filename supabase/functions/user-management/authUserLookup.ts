import type { SupabaseClient, User } from "npm:@supabase/supabase-js@2.119.2";

/** Auth is not an exposed Data API schema; never mistake a lookup failure for absence. */
export async function buscarUsuarioPorCorreo(
  adminClient: SupabaseClient,
  email: string,
): Promise<User | null> {
  const normalized = email.trim().toLowerCase();
  const perPage = 1000;
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await adminClient.auth.admin.listUsers({ page, perPage });
    if (error) throw error;
    if (!data?.users) throw new Error("503:No pudimos consultar las cuentas existentes. Intenta de nuevo.");
    const user = data.users.find((u) => u.email?.toLowerCase() === normalized);
    if (user) return user;
    if (data.users.length < perPage) return null;
  }
  throw new Error("503:La búsqueda de cuentas no se completó. Intenta de nuevo.");
}