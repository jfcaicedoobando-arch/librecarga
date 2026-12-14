import { z } from "zod";
import { decimalPersistido as decimal } from "@/lib/financial/decimalPersistido";
import { esRegistro } from "@/lib/domain/registros";

const cambio = z.object({
  concepto: z.string().optional(), moneda: z.string().optional(),
  monto_anterior: decimal.nullish(), monto_actual: decimal.nullish(),
  delta_abs: decimal.nullish(), delta_pct: decimal.nullish(), motivo: z.string().optional(),
});
export type CambioTarifa = z.infer<typeof cambio>;
const aplicado = cambio.extend({ concepto: z.string().min(1) });
export type DeltaAplicado = z.infer<typeof aplicado>;

export function cambiosInformativos(raw: unknown): CambioTarifa[] {
  const filas = esRegistro(raw) ? raw.cambios : raw;
  return cambio.array().safeParse(filas).data ?? [];
}

export function deltaAplicado(raw: unknown): DeltaAplicado[] {
  if (!esRegistro(raw)) return [];
  // Un snapshot sellado vacío no debe recuperar cambios informativos unitarios.
  const filas = raw.costos_refrescados ?? raw.cambios;
  return aplicado.array().safeParse(filas).data ?? [];
}
