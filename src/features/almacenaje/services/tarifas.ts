import { CAP_LISTA } from "@/constants/queryCaps";
import { supabase } from "@/integrations/supabase/client";
import { toDbJson } from "@/lib/supabase/cast";
import { recargosParaRpc, type TarifaRecargoInput } from "@/features/costeo/services/tarifas";
import type { PeriodicidadAlmacenaje, UNIDADES_ALMACENAJE } from "../domain/calculo";

export interface TarifaAlmacenajeInput {
  solicitud_pricing_id: string;
  proveedor_id: string;
  moneda: "USD" | "MXN";
  flete_base: number;
  minimo: number | null;
  unidad: (typeof UNIDADES_ALMACENAJE)[number];
  periodicidad: PeriodicidadAlmacenaje;
  vigente_desde: string;
  vigente_hasta: string;
  notas: string;
}

export async function listarAlmacenes(organizationId: string): Promise<Array<{ id: string; nombre: string }>> {
  const { data, error } = await supabase.from("proveedores").select("id, nombre")
    .eq("organization_id", organizationId).eq("tipo", "Almacenes").is("deleted_at", null)
    .order("nombre").order("id").limit(CAP_LISTA);
  if (error) throw error;
  return data ?? [];
}

export function faltantesTarifaAlmacenaje(f: TarifaAlmacenajeInput): string[] {
  const faltantes: string[] = [];
  if (!f.proveedor_id) faltantes.push("Almacén proveedor");
  if (!(f.flete_base > 0)) faltantes.push("Tarifa de almacenaje");
  if (!f.vigente_desde || !f.vigente_hasta || f.vigente_hasta < f.vigente_desde) faltantes.push("Vigencia");
  return faltantes;
}

export async function crearTarifaAlmacenaje(f: TarifaAlmacenajeInput, recargos: TarifaRecargoInput[], organizationId: string): Promise<void> {
  const { error } = await supabase.rpc("crear_tarifa_con_recargos_rpc", {
    p_organization_id: organizationId,
    p_tarifa: toDbJson({
      modo: "Almacenaje",
      proveedor_id: f.proveedor_id,
      solicitud_pricing_id: f.solicitud_pricing_id,
      moneda: f.moneda,
      flete_base: f.flete_base,
      minimo: f.minimo,
      almacenaje_unidad_cobro: f.unidad,
      almacenaje_periodicidad: f.periodicidad,
      vigente_desde: f.vigente_desde,
      vigente_hasta: f.vigente_hasta,
      notas: f.notas || null,
      unidad_flete: f.unidad,
    }),
    p_recargos: toDbJson(recargosParaRpc(recargos)),
  });
  if (error) throw error;
}
