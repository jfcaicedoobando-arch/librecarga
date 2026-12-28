import { z } from "zod";
import { clienteConciliacion } from "@/services/conciliacion2027";

const id = z.guid();
export const datosLote = z.object({
  cuenta: id, banco: z.string(), movimiento: id, lote: id, fecha: z.string(), moneda: z.string(),
  original: z.number(), auxiliar: z.number(), vigente: z.number(), diferencia: z.number(), bajas: z.number().int(),
  revision: z.string().regex(/^[a-f0-9]{64}$/),
  bloqueo: z.enum(["equilibrado", "origen", "reemplazo", "periodo", "pausa", "vinculo", "fiscal"]).nullable(),
  aplicaciones: z.array(z.object({
    factura: id, folio: z.string(), uuid: z.string().nullable(), monto: z.number(), pago: id, baja: z.boolean(),
    reemplazo: id.nullable(), individual: id.nullable(), rep: z.string().nullable(), folioRep: z.number().nullable(),
  })),
});
export type DatosLote = z.infer<typeof datosLote>;

async function consultar(lote: string, version: string | null, motivo: string | null) {
  const { data, error } = await clienteConciliacion().rpc("banco_revisar_lote", {
    p_lote: lote, p_version: version, p_motivo: motivo,
  });
  if (error) throw new Error("No se pudo confirmar el lote. Actualiza el detalle y revisa los movimientos y permisos.");
  return data;
}

export async function revisarLote(lote: string) {
  const vista = datosLote.safeParse(await consultar(lote, null, null));
  if (!vista.success || vista.data.lote !== lote) throw new Error("No se pudo comprobar el detalle de este lote.");
  return vista.data;
}

export async function aplicarLote({ vista, motivo }: { vista: DatosLote; motivo: string }) {
  if (vista.bloqueo || motivo.trim().length < 10) throw new Error("Revisa el lote y explica la corrección.");
  const acuse = z.object({
    lote: z.literal(vista.lote), movimiento: z.literal(vista.movimiento), revision: z.literal(vista.revision),
    anterior: z.literal(vista.auxiliar), actual: z.literal(vista.vigente),
  }).safeParse(await consultar(vista.lote, vista.revision, motivo.trim()));
  if (!acuse.success) throw new Error("Actualiza el auxiliar y comprueba el importe antes de reintentar.");
  return acuse.data;
}
