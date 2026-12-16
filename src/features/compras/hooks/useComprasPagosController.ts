/**
 * P1-B — Controlador de /compras/pagos.
 *
 * Filtros en la URL, consulta del listado global de pagos, métodos
 * disponibles, KPIs y exportación CSV. Sin JSX.
 */
import { useCallback, useMemo } from "react";
import { parseAsString, useQueryState } from "nuqs";
import { useFiltroUrl, useTextoUrl } from "@/hooks/shared";
import { useOrgFilter } from "@/hooks/shared/useOrgFilter";
import { useQuery } from "@tanstack/react-query";
import { compras } from "../queryKeys";
import { listarPagosProveedorGlobal } from "@/features/compras/services/pagosGlobal";
import { todayLocalISO } from "@/lib/date/today";
import { descargarBlob } from "@/lib/downloadBlob";
import { toCSV } from "@/lib/io/csv";
import { notifySuccess, notifyError } from "@/lib/ui/appFeedback";
import { RANGO_INVERTIDO_MENSAJE } from "@/lib/ui/rangoFechasCopy";
import { metodoVisible, tipoNoMonetario } from "../ajustePagoCopy";

export const MONEDAS_FILTRO = ["todas", "MXN", "USD", "EUR"] as const;
export type MonedaFiltro = (typeof MONEDAS_FILTRO)[number];

const SIN_FECHA_SENTINEL = "all";

function firstOfMonth(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
}

export function useComprasPagosController() {
  // M8 (Ola 8): filtros en la URL → el listado se puede compartir por link.
  // Usar centinela explícito al limpiar fecha para no rebotar al default del mes.
  const [rawDesde, setRawDesde] = useQueryState("desde", parseAsString);
  const [rawHasta, setRawHasta] = useQueryState("hasta", parseAsString);
  const desde = rawDesde === null ? firstOfMonth() : rawDesde === SIN_FECHA_SENTINEL ? "" : rawDesde;
  const hasta = rawHasta === null ? todayLocalISO() : rawHasta === SIN_FECHA_SENTINEL ? "" : rawHasta;
  const setDesde = useCallback(
    (v: string) => { void setRawDesde(v === "" ? SIN_FECHA_SENTINEL : v); },
    [setRawDesde],
  );
  const setHasta = useCallback(
    (v: string) => { void setRawHasta(v === "" ? SIN_FECHA_SENTINEL : v); },
    [setRawHasta],
  );
  const [moneda, setMoneda] = useFiltroUrl<MonedaFiltro>("moneda", MONEDAS_FILTRO, "todas");
  const [metodoPago, setMetodoPago] = useTextoUrl("metodo", "todos");
  const [search, setSearch] = useTextoUrl("q");
  const { organizationId, orgListo } = useOrgFilter();
  const errorRango = desde && hasta && desde > hasta ? RANGO_INVERTIDO_MENSAJE : null;
  const filtrosBase = {
    desde,
    hasta,
    moneda: moneda === "todas" ? undefined : moneda,
    search: search.trim() || undefined,
  };
  const consultaHabilitada = orgListo && !errorRango;

  const { data: rows = [], isLoading, isError, refetch } = useQuery({
    queryKey: compras.pagosGlobal({ desde, hasta, moneda, metodoPago, search }, organizationId),
    queryFn: () =>
      listarPagosProveedorGlobal(
        {
          ...filtrosBase,
          metodoPago: metodoPago === "todos" ? undefined : metodoPago,
        },
        organizationId,
      ),
    // N-3: no consultar hasta que el contexto de organización resolvió.
    enabled: consultaHabilitada,
  });

  // Las opciones usan el mismo alcance que "Todos", sin el propio filtro de método.
  const { data: pagosTodosMetodos } = useQuery({
    queryKey: compras.pagosGlobal({ desde, hasta, moneda, metodoPago: "todos", search }, organizationId),
    queryFn: () => listarPagosProveedorGlobal(filtrosBase, organizationId),
    enabled: consultaHabilitada && metodoPago !== "todos",
    staleTime: 30_000,
  });
  const pagosParaMetodos = metodoPago === "todos" ? rows : pagosTodosMetodos;
  const metodosDisponibles = useMemo(() => {
    const set = new Set<string>();
    pagosParaMetodos?.forEach((pago) => {
      const metodo = metodoVisible(pago);
      if (metodo) set.add(metodo);
    });
    if (metodoPago !== "todos") set.add(metodoPago);
    return Array.from(set).sort();
  }, [pagosParaMetodos, metodoPago]);

  const totalMxn = rows.filter((r) => r.moneda === "MXN" && !tipoNoMonetario(r)).reduce((a, r) => a + r.monto, 0);
  const totalUsd = rows.filter((r) => r.moneda === "USD" && !tipoNoMonetario(r)).reduce((a, r) => a + r.monto, 0);
  const totalEur = rows.filter((r) => r.moneda === "EUR" && !tipoNoMonetario(r)).reduce((a, r) => a + r.monto, 0);

  const handleExport = () => {
    if (errorRango) return;
    try {
      const csv = toCSV(
        rows.map((r) => ({
          fecha: r.fecha_pago,
          proveedor: r.proveedor_nombre ?? "",
          folio_interno: r.factura_folio_interno ?? "",
          folio_proveedor: r.factura_folio_proveedor ?? "",
          metodo: tipoNoMonetario(r) ? "" : r.metodo_pago,
          referencia: r.referencia ?? "",
          moneda: r.moneda,
          monto: r.monto,
          tipo_cambio_usd: r.tipo_cambio_usd ?? "",
          tipo_movimiento: tipoNoMonetario(r) ?? "Pago",
        })),
      );
      descargarBlob(
        new Blob([csv], { type: "text/csv;charset=utf-8" }),
        `pagos-proveedor-${desde}-${hasta}.csv`,
      );
      notifySuccess(undefined, {
        title: "CSV descargado",
        description: `${rows.length} registros exportados.`,
      });
    } catch (e) {
      notifyError(undefined, {
        title: "No se pudo exportar el CSV",
        error: e,
        method: "EXPORT_PAGOS_CSV",
      });
    }
  };

  return {
    desde, setDesde, hasta, setHasta, errorRango,
    moneda, setMoneda, metodoPago, setMetodoPago, search, setSearch,
    rows, isLoading: !orgListo || isLoading, isError, refetch,
    metodosDisponibles, totalMxn, totalUsd, totalEur,
    handleExport,
  };
}
