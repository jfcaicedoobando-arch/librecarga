import { supabase } from "@/integrations/supabase/client";
import { fromDb } from "@/lib/supabase/cast";
import type { ReporteAuditoria } from "@/features/auditoria/types";

export async function fetchReporteAuditoria(): Promise<ReporteAuditoria> {
  const { data, error } = await supabase.rpc("auditoria_embarques_org");
  if (error) throw error;
  return fromDb<ReporteAuditoria>(data);
}

export async function fetchAuditoriaPendientesCount(): Promise<number> {
  const { data, error } = await supabase.rpc("auditoria_pendientes_count" as never);
  if (error?.code === "42501") return 0;
  if (error) throw error;
  if (typeof data !== "number") throw new Error("El conteo de auditoría no devolvió un número.");
  return data;
}
