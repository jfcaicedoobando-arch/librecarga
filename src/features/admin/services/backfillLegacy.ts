import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";

const conteo = z.number().int().nonnegative();
const resultado = z.object({
  ejecutado_at: z.string(),
  totales: z.object({
    conceptos_actualizados: conteo,
    embarques_afectados: conteo,
    proformas_actualizadas: conteo,
  }),
});
export type BackfillLegacyResult = z.infer<typeof resultado>;

export async function runAuditoriaBackfillLegacy(): Promise<BackfillLegacyResult> {
  const { data, error } = await supabase.rpc("run_auditoria_backfill_legacy");
  if (error) throw error;
  return resultado.parse(data);
}
