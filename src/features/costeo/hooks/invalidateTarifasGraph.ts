import type { QueryClient, QueryKey } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query";

export const TARIFAS_INVALIDATE_KEYS: readonly QueryKey[] = [
  queryKeys.costeo.tarifas.all,
  queryKeys.costeo.tarifario.tarifasRoot,
  queryKeys.costeo.tarifas.topRoot,
  queryKeys.costeo.tarifas.resumenRoot,
  queryKeys.costeo.tarifas.diagnosticoRoot,
  queryKeys.cotizaciones.tarifaVinculadaRoot,
  queryKeys.crm.pricingTarifasAereasRoot,
  queryKeys.crm.pricingTarifasTerrestresRoot,
  queryKeys.portalAgente.tarifas(),
  queryKeys.crm.pricingTarifas,
];

/**
 * Invalida el grafo completo de caché dependiente de tarifas de Costeo
 * (listados, tarifario, Top-3 cotización, resumen, vinculado, Pricing y Portal Agente).
 */
export function invalidateTarifasGraph(qc: QueryClient): Promise<void[]> {
  return Promise.all(
    TARIFAS_INVALIDATE_KEYS.map((queryKey) => qc.invalidateQueries({ queryKey })),
  );
}
