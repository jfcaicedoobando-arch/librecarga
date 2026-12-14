import { z } from "zod";
import { esTipoIvaSat } from "./tipoIvaSat";

import { decimalPersistido as decimal } from "./decimalPersistido";
const opcional = decimal.nullish().transform((v) => v ?? undefined).optional();
const texto = z.string().nullish().transform((v) => v ?? undefined).optional();
const impuesto = z.object({
  type: texto, rate: opcional, factor: texto, withholding: z.boolean().nullish().transform((v) => v ?? undefined).optional(),
});
const fiscal = z.object({
  taxes: z.array(impuesto).nullish().transform((v) => v ?? undefined).optional(),
  taxability: z.string().nullish(),
});
const concepto = fiscal.extend({
  id: z.string().nullish(),
  descripcion: texto, concepto: texto, cantidad: opcional, precio_unitario: opcional,
  precio: opcional, importe: opcional, total: opcional,
  clave_sat: z.string().nullish(), clave_unidad: z.string().nullish(), unidad: z.string().nullish(),
  tipo_iva: z.string().nullish().transform((v) => esTipoIvaSat(v) ? v : null).optional(),
  tasa_iva_aplicada: opcional, tasa_iva: opcional, tasa_ret_isr: decimal.nullish(), tasa_ret_iva: decimal.nullish(),
  monto_ret_isr: decimal.nullish(), monto_ret_iva: decimal.nullish(),
  embarque_id: z.string().nullish(), embarque_expediente: z.string().nullish(),
  product: fiscal.nullish().transform((v) => v ?? undefined).optional(),
});
const documento = z.object({ conceptos: z.array(concepto) });

export type ConceptoSnapshot = z.infer<typeof concepto>;

/** Un desglose inválido no debe convertirse en una sugerencia parcial de nota de crédito. */
export function conceptosDeSnapshot(snapshot: unknown): ConceptoSnapshot[] {
  const parsed = documento.safeParse(snapshot);
  return parsed.success ? parsed.data.conceptos : [];
}
