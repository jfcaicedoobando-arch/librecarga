import { z } from "zod";
import { captureAuthDataScope } from "@/lib/auth/authOperationScope";
import { clienteConciliacion } from "@/services/conciliacion2027";
import type { ConRepAgrupado } from "../domain/conciliacionTypes";

const lote = 500;
const recibos = z.array(z.object({
  movimiento: z.guid(),
  folio: z.string().trim().min(1).max(80).nullable(),
}));

/** Sólo metadatos. Una consulta incompleta no debe ofrecer el abono para un segundo cobro. */
export async function conRepAgrupado<T extends { id: string; abono: number; estado_conciliacion: string }>(
  filas: T[],
): Promise<(T & ConRepAgrupado)[]> {
  const sesion = captureAuthDataScope();
  const ids = filas.filter(m => m.abono > 0 && m.estado_conciliacion === "Pendiente").map(m => m.id);
  const porId = new Map<string, { folio: string | null }>();
  for (let i = 0; i < ids.length; i += lote) {
    const parte = ids.slice(i, i + lote);
    const { data, error } = await clienteConciliacion().rpc("banco_reps_agrupados", { p_movimientos: parte });
    sesion.assertCurrent();
    if (error) throw error;
    const esperados = new Set(parte);
    for (const { movimiento, folio } of recibos.parse(data)) {
      if (!esperados.delete(movimiento)) throw new Error("El REP no coincide con el abono solicitado.");
      porId.set(movimiento, { folio });
    }
  }
  return filas.map(m => {
    const repAgrupado = porId.get(m.id);
    return repAgrupado ? { ...m, repAgrupado } : m;
  });
}
