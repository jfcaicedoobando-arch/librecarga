/**
 * Servicio: carga una tarifa marítima vinculada a una cotización (por id).
 * Lee de la vista `costeo_tarifas_vigentes_v` para reutilizar la misma forma
 * (`TopTarifaRow`) que devuelve el buscador del módulo Costeo.
 *
 * Si la tarifa ya no existe (fue borrada → FK ON DELETE SET NULL) o ya no está
 * en la vista de vigentes (vencida, reemplazada), devuelve `null` y el caller
 * mostrará el aviso correspondiente.
 */
import { supabase } from "@/integrations/supabase/client";
import type { TopTarifaRow } from "@/features/costeo/types";
import { fetchRecargosDeTarifa } from "@/features/costeo/services/topTarifas";
import { resolverTasasDof } from "@/features/costeo/services/tarifas/queries.helpers";
import { calcularTotalComparableTarifa } from "@/features/costeo/domain/totalComparable";

export async function fetchTarifaVinculada(tarifaId: string): Promise<TopTarifaRow | null> {
  const { data, error } = await supabase
    .from("costeo_tarifas_vigentes_v")
    .select("*")
    .eq("id", tarifaId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const row = data as TopTarifaRow;
  const recargos = await fetchRecargosDeTarifa(row.id);
  const tasas = await resolverTasasDof([{ moneda: row.moneda, recargos }]);
  const { recargos_total, total_comparable, fx_incompleto } = calcularTotalComparableTarifa(
    row.flete_base,
    row.moneda,
    recargos,
    tasas,
  );
  return { ...row, recargos, recargos_total, total_comparable, fx_incompleto };
}
