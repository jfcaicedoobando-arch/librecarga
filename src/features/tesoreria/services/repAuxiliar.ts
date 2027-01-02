import { z } from "zod";
import { captureAuthDataScope } from "@/lib/auth/authOperationScope";
import { clienteConciliacion } from "@/services/conciliacion2027";
import type { IndicadoresAuxiliar } from "../domain/conciliacionTypes";

const lote = 500;
const reintegros = z.array(z.object({ movimiento: z.guid() }));
const recibos = z.array(z.object({
  movimiento: z.guid(),
  folio: z.string().trim().min(1).max(80).nullable(),
}));

/** Sólo metadatos. Una consulta incompleta no debe ofrecer el abono para un segundo cobro. */
export async function conIndicadoresAuxiliar<T extends { id: string; abono: number; estado_conciliacion: string }>(
  filas: T[], sesion = captureAuthDataScope(),
): Promise<(T & IndicadoresAuxiliar)[]> {
  sesion.assertCurrent();
  const ids = [...new Set(filas.filter(m => m.abono > 0 && m.estado_conciliacion === "Pendiente").map(m => m.id))];
  const porId = new Map<string, IndicadoresAuxiliar>();
  for (let i = 0; i < ids.length; i += lote) {
    const parte = ids.slice(i, i + lote);
    const cliente = clienteConciliacion();
    const [rep, reintegro] = await Promise.all([
      cliente.rpc("banco_reps_agrupados", { p_movimientos: parte }),
      cliente.rpc("banco_reintegros_conciliados", { p_movimientos: parte }),
    ]);
    sesion.assertCurrent();
    if (rep.error) throw rep.error;
    if (reintegro.error) throw reintegro.error;
    // Un abono no puede ser simultáneamente un reintegro y un cobro.
    const esperados = new Set(parte);
    for (const { movimiento, folio } of recibos.parse(rep.data)) {
      if (!esperados.delete(movimiento)) throw new Error("El REP no coincide con el abono solicitado.");
      porId.set(movimiento, { repAgrupado: { folio } });
    }
    for (const { movimiento } of reintegros.parse(reintegro.data)) {
      if (!esperados.delete(movimiento)) throw new Error("El reintegro no coincide con el abono solicitado.");
      porId.set(movimiento, { reintegroConciliado: true });
    }
  }
  return filas.map(m => {
    const indicadores = porId.get(m.id);
    return indicadores ? { ...m, ...indicadores } : m;
  });
}
