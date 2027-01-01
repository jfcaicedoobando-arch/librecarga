/**
 * Conteo de movimientos bancarios pendientes de conciliar (toda la
 * organización; RLS acota por tenant). Alimenta el aviso del dashboard de
 * Tesorería sin traer los renglones.
 */
import { z } from "zod";
import { clienteConciliacion } from "@/services/conciliacion2027";

export async function contarMovimientosPendientes(): Promise<number> {
  const { data, error } = await clienteConciliacion().rpc("banco_contar_pendientes_pago");
  if (error) throw error;
  return z.int().nonnegative().parse(data);
}
