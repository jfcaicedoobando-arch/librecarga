import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";

const ventaSchema = z.object({
  descripcion: z.string(), cantidad: z.number(), precio_unitario: z.number(), total: z.number(), moneda: z.string(),
});
const salidaSchema = z.object({
  id: z.string(), estado: z.string(), fecha_solicitada: z.string(),
  comentario: z.string().nullable(), motivo_rechazo: z.string().nullable(),
}).nullable();
const servicioSchema = z.object({
  id: z.string(), embarque_id: z.string(), expediente: z.string(), descripcion_mercancia: z.string().nullable(),
  almacen: z.string().nullable(), fecha_ingreso_estimada: z.string().nullable(), fecha_salida_estimada: z.string().nullable(),
  fecha_ingreso_real: z.string().nullable(), fecha_salida_real: z.string().nullable(), dias_estadia: z.number().nullable(),
  estado: z.string(), ventas: z.array(ventaSchema), salida: salidaSchema,
});
export type PortalAlmacenaje = z.infer<typeof servicioSchema>;

export async function fetchPortalAlmacenajes(servicioId?: string): Promise<PortalAlmacenaje[]> {
  const { data, error } = await supabase.rpc("portal_almacenajes", { p_servicio_id: servicioId ?? undefined });
  if (error) throw error;
  return z.array(servicioSchema).parse(data ?? []);
}

export async function solicitarSalidaAlmacenaje(input: {
  servicioId: string; fecha: string; comentario: string; requestId: string;
}) {
  const { error } = await supabase.rpc("almacenaje_solicitar_salida", {
    p_servicio_id: input.servicioId, p_fecha: input.fecha, p_comentario: input.comentario, p_request_id: input.requestId,
  });
  if (error) throw error;
}
