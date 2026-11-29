import { useCosteoAgentes } from "@/features/costeo/hooks/useCosteoAgentes";
import { useCosteoRutas } from "@/features/costeo/hooks/useCosteoRutas";
import { useTiposContenedor } from "@/features/catalogos/hooks";
import {
  destinoDe,
  etiquetaRutaCompleta,
  origenDe,
} from "@/features/costeo/utils/puertoLabel";
import type { useCosteoTarifasPageState } from "../useCosteoTarifasPageState";

export function useFiltrosCatalogoCosteo(
  rutaIdFromUrl: string | null | undefined,
  primeraTarifa: ReturnType<typeof useCosteoTarifasPageState>["tarifas"][number] | undefined,
) {
  const agentesQ = useCosteoAgentes();
  const tiposQ = useTiposContenedor();
  const rutasQ = useCosteoRutas();
  const agentes = agentesQ.data ?? [];
  const tipos = tiposQ.data ?? [];
  const rutas = rutasQ.data ?? [];
  const rutaUrl = rutas.find((r) => r.id === rutaIdFromUrl);
  const rutaLabel = primeraTarifa
    ? etiquetaRutaCompleta(origenDe(primeraTarifa), destinoDe(primeraTarifa))
    : rutaUrl
      ? `${rutaUrl.puerto_origen_nombre ?? "—"} → ${rutaUrl.puerto_destino_nombre ?? "—"}`
      : "ruta seleccionada";
  const catalogosConError = agentesQ.isError || tiposQ.isError || rutasQ.isError;
  const retryingCatalogos = agentesQ.isFetching || tiposQ.isFetching || rutasQ.isFetching;
  const reintentarCatalogos = () => {
    if (agentesQ.isError) void agentesQ.refetch();
    if (tiposQ.isError) void tiposQ.refetch();
    if (rutasQ.isError) void rutasQ.refetch();
  };
  return { agentes, tipos, rutaLabel, catalogosConError, retryingCatalogos, reintentarCatalogos };
}
