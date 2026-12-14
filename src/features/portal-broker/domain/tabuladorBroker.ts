import { z } from "zod";
import { decimalPersistido as decimal } from "@/lib/financial/decimalPersistido";
import { esRegistro } from "@/lib/domain/registros";
/** Tabulador oficial de comisiones de brokers (la base lo aplica; aquí sólo se muestra). */
export const TABULADOR_BROKER = [
  { servicio: "maritimo_fcl", nombre: "Flete marítimo FCL", unidad: "Contenedor", pct: 15, minimo: null },
  { servicio: "maritimo_lcl", nombre: "Flete marítimo LCL", unidad: "Embarque", pct: 15, minimo: 25 },
  { servicio: "aereo", nombre: "Flete aéreo", unidad: "Embarque", pct: 15, minimo: 25 },
  { servicio: "despacho_aduanal", nombre: "Despacho aduanal", unidad: "Servicio", pct: 15, minimo: 25 },
  { servicio: "terrestre_ftl", nombre: "Flete terrestre FTL", unidad: "Contenedor / viaje", pct: 10, minimo: 20 },
  { servicio: "terrestre_ltl", nombre: "Flete terrestre LTL", unidad: "Embarque", pct: 10, minimo: 20 },
] as const;

export const RETENCION_USD_POR_OPERACION = 150;

const servicioDesglose = z.object({
  servicio: z.string().min(1), unidades: decimal.optional(),
  ganancia_usd: decimal.optional(), retencion_usd: decimal.optional(), base_usd: decimal.optional(),
  pct: decimal.optional(), minimo_usd: decimal.optional(), minimo_aplicado: z.boolean().optional(),
  comision_usd: decimal.optional(),
});
export type ServicioDesglose = z.infer<typeof servicioDesglose>;

export function nombreServicio(servicio: string): string {
  return TABULADOR_BROKER.find((t) => t.servicio === servicio)?.nombre ?? servicio;
}

/** Lee el desglose guardado por la base; tolera renglones sin desglose. */
export function serviciosDesglose(desglose: unknown): ServicioDesglose[] {
  if (!esRegistro(desglose)) return [];
  const parsed = servicioDesglose.array().safeParse(desglose.servicios);
  return parsed.success ? parsed.data : [];
}
