import { supabase } from "@/integrations/supabase/client";
import { fetchInChunks } from "@/lib/supabase/chunkedIn";
import type { captureAuthDataScope } from "@/lib/auth/authOperationScope";

export async function destinosCobros(ids: string[], scope: ReturnType<typeof captureAuthDataScope>) {
  const { organizationId } = scope;
  if (!organizationId || !scope.userId) return [];
  return fetchInChunks(ids, async lote => {
    scope.assertCurrent();
    const { data, error } = await supabase.from("facturas")
      .select("id, numero, cliente_nombre")
      .eq("organization_id", organizationId)
      .in("id", lote)
      .is("deleted_at", null);
    scope.assertCurrent();
    if (error) throw error;
    return data ?? [];
  });
}
