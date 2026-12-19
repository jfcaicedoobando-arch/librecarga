import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { z } from "zod";

export async function confirmarIngreso(servicioId: string, fecha: string, requestId: string) {
  const { error } = await supabase.rpc("almacenaje_confirmar_ingreso", {
    p_servicio_id: servicioId, p_fecha: fecha, p_request_id: requestId,
  });
  if (error) throw error;
}

export async function confirmarCargos(servicioId: string, requestId: string) {
  const { error } = await supabase.rpc("almacenaje_confirmar_cargos", {
    p_servicio_id: servicioId, p_request_id: requestId,
  });
  if (error) throw error;
}

type ResolucionSalida = { salidaId: string; motivo: string } & (
  | { decision: "confirmada"; fechaReal: string }
  | { decision: "rechazada"; fechaReal: null }
);

export async function resolverSalida(v: ResolucionSalida) {
  const { error } = await supabase.rpc("almacenaje_resolver_salida", {
    p_salida_id: v.salidaId, p_decision: v.decision, p_motivo: v.motivo,
    // Supabase genera string para date. Un rechazo exige conservar el null de SQL.
    p_fecha_real: v.fechaReal!,
  });
  if (error) throw error;
}

const cargoSchema = z.object({
  moneda: z.string(), fecha_ingreso: z.string(), fecha_salida: z.string(),
  dias: z.number(), periodos: z.number(), periodicidad: z.string(), unidad_cobro: z.string(),
  cantidad_unidades: z.number(), cantidad_calculo: z.number(), tarifa_costo: z.number(),
  tarifa_venta: z.number(), minimo: z.number(), costo: z.number(), venta: z.number(),
});
export type CargoAlmacenaje = z.infer<typeof cargoSchema>;
export interface TarifaOperacionAlmacenaje {
  unidad: string; periodicidad: string; proveedor: string;
}
export interface OperacionAlmacenaje {
  servicio: Tables<"almacenaje_servicios">;
  salidas: Tables<"almacenaje_salidas">[];
  cargos: CargoAlmacenaje | null;
  tarifa: TarifaOperacionAlmacenaje | null;
}

async function fetchTarifa(cotizacionId: string): Promise<TarifaOperacionAlmacenaje | null> {
  const { data: cotizacion, error } = await supabase.from("cotizaciones").select("almacenaje_tarifa_id")
    .eq("id", cotizacionId).is("deleted_at", null).maybeSingle();
  if (error) throw error;
  if (!cotizacion?.almacenaje_tarifa_id) return null;
  const { data, error: errorTarifa } = await supabase.from("costeo_tarifas")
    .select("almacenaje_unidad_cobro, almacenaje_periodicidad, proveedor:proveedores(nombre)")
    .eq("id", cotizacion.almacenaje_tarifa_id).maybeSingle();
  if (errorTarifa) throw errorTarifa;
  if (!data) return null;
  return {
    unidad: data.almacenaje_unidad_cobro ?? "Unidad", periodicidad: data.almacenaje_periodicidad ?? "Diaria",
    proveedor: data.proveedor?.nombre ?? "Almacén proveedor",
  };
}

export async function fetchOperacionAlmacenaje(embarqueId: string): Promise<OperacionAlmacenaje | null> {
  const { data: servicio, error } = await supabase.from("almacenaje_servicios").select("*").eq("embarque_id", embarqueId).is("deleted_at", null).maybeSingle();
  if (error) throw error;
  if (!servicio) return null;
  const [tarifa, salidas, calculo] = await Promise.all([
    servicio.cotizacion_id ? fetchTarifa(servicio.cotizacion_id) : Promise.resolve(null),
    supabase.from("almacenaje_salidas").select("*").eq("servicio_id", servicio.id).order("created_at", { ascending: false }),
    supabase.rpc("almacenaje_calcular_cargos", { p_servicio_id: servicio.id }),
  ]);
  if (salidas.error) throw salidas.error;
  if (calculo.error?.message === "LC_ALMACEN_FECHAS_INCOMPLETAS") {
    return { servicio, tarifa, salidas: salidas.data ?? [], cargos: null };
  }
  if (calculo.error) throw calculo.error;
  return { servicio, tarifa, salidas: salidas.data ?? [], cargos: cargoSchema.parse(calculo.data) };
}
