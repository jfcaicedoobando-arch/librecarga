import { supabase } from "@/integrations/supabase/client";
import { reportCaughtError } from "@/lib/observability/reportCaughtError";
import { conflictoConcurrenciaError } from "@/lib/errors/concurrencia";
import { mapConciliacionError } from "./conciliacionErrors";

export async function conciliarConPago(movId: string, tipo: "cxc" | "cxp", pagoId: string) {
  const { error } = await supabase.rpc("conciliar_movimiento_pago" as never, {
    p_mov: movId,
    p_tipo: tipo,
    p_pago: pagoId,
  } as never);
  if (!error) return;
  if (error.message.includes("LC_CONCILIACION_CONCURRENTE")) throw conflictoConcurrenciaError();
  reportCaughtError(error, { feature: "tesoreria", op: "conciliacion.failed", tipo }, {
    pgCode: error.code, movId, pagoId,
  });
  mapConciliacionError(error);
}
