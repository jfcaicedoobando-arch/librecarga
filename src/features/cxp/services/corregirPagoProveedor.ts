import { LC_CODE_MESSAGES_CONCILIACION as mensajes } from "@/lib/errors/lcCodeMessages.conciliacion";
import { z } from "zod";
import { clienteConciliacion } from "@/services/conciliacion2027";
import type { PagoEditable } from "../hooks/usePagoProveedorForm";

const propuesta = z.object({
  estado: z.literal("propuesta"),
  version: z.string().regex(/^[0-9a-f]{64}$/),
  origen: z.string().uuid(),
  factura: z.string().uuid(),
  fecha: z.string(),
  moneda: z.string(),
  importe: z.number().positive(),
  concepto: z.string(),
  referencia: z.string(),
  saldoOrigen: z.number(),
  saldoDestino: z.number(),
});
export type PropuestaPago = z.infer<typeof propuesta>;
const respuesta = z.discriminatedUnion("estado", [
  propuesta,
  z.object({ estado: z.literal("registrado"), movimiento: z.string().uuid() }),
  z.object({ estado: z.literal("sin_cambios"), movimiento: z.string().uuid() }),
]);

export async function corregirPagoProveedor(
  pago: PagoEditable, factura: string, cuenta: string, fecha: string,
  confirmacion?: { version: string; motivo: string },
) {
  const { data, error } = await clienteConciliacion().rpc("banco_corregir_pago_proveedor", {
    p_pago: pago.id, p_cuenta: cuenta, p_fecha: fecha,
    // SAFE-CAST: el generador omite NULL; sin confirmación la RPC recibe NULL y devuelve la vista previa.
    p_version: (confirmacion?.version ?? null) as string,
    // SAFE-CAST: mismo caso que p_version.
    p_motivo: (confirmacion?.motivo.trim() ?? null) as string,
  });
  if (error) throw new Error(mensajes[error.message] ?? "Revisa ambas cuentas y actualiza el pago antes de reintentar.");
  const r = respuesta.safeParse(data);
  if (!r.success) throw new Error("No se pudo verificar el resultado. Actualiza el pago antes de reintentar.");
  const p = r.data;
  if (p.estado === "propuesta" && (p.origen !== pago.cuenta_bancaria_id || p.factura !== factura ||
    p.fecha !== pago.fecha_pago || p.importe !== pago.monto || p.moneda !== pago.moneda)) {
    throw new Error("El pago cambió. Vuelve a abrir el detalle.");
  }
  return p;
}
