import { useMemo } from "react";
import { useCarteraPendiente } from "@/features/bandejas/hooks/useBandejas";
import { resumirCartera, matchesUrgencia, type UrgenciaCartera } from "@/features/bandejas/domain/aggregates";
import { equivalenteMxn } from "@/features/bandejas/domain/carteraFx";
import { useExchangeRates } from "@/features/catalogos/hooks";
import { useClientPagedList } from "@/hooks/shared/useClientPagedList";
import { buildCarteraColumns, type CarteraRow } from "@/features/bandejas/routes/_sections/carteraColumns";

export interface CarteraFilters extends Record<string, string> {
  moneda: string;
  urgencia: string;
}

export const DEFAULT_FILTERS: CarteraFilters = { moneda: "todas", urgencia: "accionable" };

export function useCarteraPage(onRecordatorio?: (row: CarteraRow) => void) {
  const { data: resultado, isLoading, isError, refetch } = useCarteraPendiente();
  const data = useMemo(() => resultado?.rows ?? [], [resultado]);
  // N10: la RPC devuelve hasta 500 facturas; la pantalla debe poder avisar
  // cuando hay más en la base en vez de presentar el corte como total.
  const truncado = resultado?.truncado ?? false;
  const totalEnBase = resultado?.total ?? data.length;
  const { data: rates } = useExchangeRates();
  const tcUsdMxn = rates?.usdMxn ?? 0;
  const tcEurMxn = !rates?.esFallback && !rates?.eurEsFallback ? (rates?.eurMxn ?? 0) : 0;

  const monedas = useMemo(
    () => Array.from(new Set(data.map((r) => r.moneda).filter(Boolean))).sort(),
    [data],
  );

  const paged = useClientPagedList<CarteraRow, CarteraFilters>({
    data,
    isLoading,
    defaultFilters: DEFAULT_FILTERS,
    filterLabels: { moneda: "Moneda", urgencia: "Urgencia" },
    defaultSort: { key: "dias", dir: "desc" },
    searchAccessor: (r) =>
      `${r.numero ?? ""} ${r.cliente_nombre ?? ""} ${r.expediente ?? ""}`,
    filterPredicate: (r, ff) => {
      if (ff.moneda !== "todas" && r.moneda !== ff.moneda) return false;
      if (!matchesUrgencia(r.dias_vencido, ff.urgencia as UrgenciaCartera)) return false;
      return true;
    },
    dateAccessor: (r) => r.fecha_vencimiento,
    sorters: {
      numero: (a, b) => (a.numero ?? "").localeCompare(b.numero ?? ""),
      cliente: (a, b) => (a.cliente_nombre ?? "").localeCompare(b.cliente_nombre ?? ""),
      vencimiento: (a, b) => (a.fecha_vencimiento ?? "").localeCompare(b.fecha_vencimiento ?? ""),
      dias: (a, b) => a.dias_vencido - b.dias_vencido,
      total: (a, b) => Number(a.total) - Number(b.total),
      saldo: (a, b) => Number(a.saldo) - Number(b.saldo),
    },
  });

  // KPIs sobre el subconjunto filtrado por urgencia + moneda (ignora búsqueda/rango
  // de fechas: los cards resumen "lo que muestra el módulo con estos filtros").
  const scoped = useMemo(
    () =>
      data.filter(
        (r) =>
          matchesUrgencia(r.dias_vencido, (paged.filters.urgencia ?? "accionable") as UrgenciaCartera) &&
          (paged.filters.moneda === "todas" || r.moneda === paged.filters.moneda),
      ),
    [data, paged.filters.urgencia, paged.filters.moneda],
  );
  const { saldosNativos, vencidasCount, vencidoNativo } = resumirCartera(scoped);
  const eqTotal = equivalenteMxn(saldosNativos, tcUsdMxn, tcEurMxn);
  const eqVencido = equivalenteMxn(vencidoNativo, tcUsdMxn, tcEurMxn);
  const columns = useMemo(() => buildCarteraColumns(onRecordatorio), [onRecordatorio]);

  return {
    data,
    truncado,
    totalEnBase,
    isLoading,
    // P1-1: la pantalla debe poder distinguir "sin cartera" de "no cargó".
    isError,
    refetch: () => void refetch(),
    monedas,
    paged,
    scoped,
    saldosNativos,
    vencidasCount,
    vencidoNativo,
    eqTotal,
    eqVencido,
    tcUsdMxn,
    tcEurMxn,
    columns,
  };
}
