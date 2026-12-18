/**
 * Tarifas del catálogo que responden a una solicitud de pricing.
 * La respuesta de pricing ES la tarifa (ligada por `solicitud_pricing_id`).
 */
import { supabase } from "@/integrations/supabase/client";
import { fromDb } from "@/lib/supabase/cast";
import { tarifasRespuestaDbSchema } from "./readSchemas";

export interface TarifaRespuestaRow {
  id: string;
  modo?: string;
  flete_base: number;
  moneda: string;
  unidad_flete: string | null;
  carta_garantia: boolean | null;
  transit_time_dias: number | null;
  vigente_desde?: string | null;
  vigente_hasta: string | null;
  minimo?: number | null;
  almacenaje_unidad_cobro?: string | null;
  almacenaje_periodicidad?: string | null;
  notas: string | null;
  aerolinea?: string | null;
  escalas?: string[] | null;
  agente: { nombre: string } | null;
  proveedor?: { nombre: string } | null;
  naviera: { name: string } | null;
  tipo: { code: string } | null;
  ruta: { origen: { name: string } | null; destino: { name: string } | null } | null;
  recargos?: Array<{ id: string; concepto: string; lado: string; monto: number; moneda: string; base: string }>;
}

const COLS = [
  "id, modo, flete_base, moneda, unidad_flete, carta_garantia, transit_time_dias, vigente_desde, vigente_hasta, minimo, almacenaje_unidad_cobro, almacenaje_periodicidad, notas, aerolinea, escalas",
  "recargos:costeo_tarifa_recargos(id, concepto, lado, monto, moneda, base)",
  "agente:costeo_agentes(nombre), proveedor:proveedores(nombre), naviera:navieras(name), tipo:tipos_contenedor(code)",
  "ruta:costeo_rutas(origen:puertos!costeo_rutas_puerto_origen_id_fkey(name), destino:puertos!costeo_rutas_puerto_destino_id_fkey(name))",
].join(", ");

export async function listarTarifasRespuesta(solicitudId: string): Promise<TarifaRespuestaRow[]> {
  const { data, error } = await supabase
    .from("costeo_tarifas").select(COLS)
    .eq("solicitud_pricing_id", solicitudId)
    .order("created_at", { ascending: true }).limit(50);
  if (error) throw error;
  return fromDb(data ?? [], tarifasRespuestaDbSchema);
}
