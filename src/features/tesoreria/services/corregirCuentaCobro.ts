import { LC_CODE_MESSAGES_CONCILIACION as mensajes } from "@/lib/errors/lcCodeMessages.conciliacion";
import { z } from "zod";
import { clienteConciliacion } from "@/services/conciliacion2027";

const respuesta = z.discriminatedUnion("estado", [
  z.object({
    estado: z.literal("propuesta"),
    version: z.string().regex(/^[0-9a-f]{64}$/),
    origen: z.string().uuid().nullable(),
    movimiento: z.string().uuid().nullable(),
    fecha: z.string(),
    moneda: z.string(),
    importe: z.number().positive(),
  }),
  z.object({ estado: z.literal("registrado"), movimiento: z.string().uuid() }),
  z.object({ estado: z.literal("sin_cambios"), movimiento: z.string().uuid() }),
]);

export async function corregirCuentaCobro(
  pago: string,
  cuenta: string,
  confirmacion?: { version: string; motivo: string },
) {
  const { data, error } = await clienteConciliacion().rpc("banco_corregir_cobro", {
    p_pago: pago,
    p_cuenta: cuenta,
    p_version: confirmacion?.version ?? null,
    p_motivo: confirmacion?.motivo.trim() ?? null,
  });
  if (error) throw new Error(mensajes[error.message] ?? "Revisa la cuenta y la moneda. Vuelve a abrir el detalle antes de reintentar.");
  const resultado = respuesta.safeParse(data);
  if (!resultado.success) throw new Error("No se pudo verificar el resultado. Actualiza el detalle antes de reintentar.");
  return resultado.data;
}
