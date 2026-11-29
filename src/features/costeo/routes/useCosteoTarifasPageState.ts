/** Estado y handlers de la página `CosteoTarifas`. */
import { useMemo, useState, useCallback } from "react";
import { useSearchParams } from "react-router";
import { useOrgActiva } from "@/hooks/shared/useOrgActiva";
import { safeLocalStorage, STORAGE_KEYS } from "@/lib/browserStorage";
import { useCosteoTarifas, useCosteoTarifaMutations } from "@/features/costeo/hooks/useCosteoTarifas";
import type { TarifaInput } from "@/features/costeo/services/tarifas";
import type { CosteoTarifaRow } from "@/features/costeo/types";
import {
  buildInitialFromTarifa, seleccionarTarifasCatalogo,
  type EstadoFiltro, type AprobacionFiltro,
} from "./CosteoTarifas.helpers";
import { todayLocalISO } from "@/lib/date/today";

export type ViewMode = "agrupada" | "tabla";
const DEFAULT_APROB: AprobacionFiltro = "todas";
const DEFAULT_ESTADO: EstadoFiltro = "todas";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function readViewMode(): ViewMode {
  return safeLocalStorage.getItem(STORAGE_KEYS.tarifasViewMode) === "tabla" ? "tabla" : "agrupada";
}

function readAprobacionFromUrl(value: string | null): AprobacionFiltro {
  return value === "borrador" || value === "vigente" || value === "programada" || value === "rechazada"
    ? value : DEFAULT_APROB;
}

export function useCosteoTarifasPageState() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { organizationId } = useOrgActiva();
  const rutaIdFromUrl = searchParams.get("ruta") ?? undefined;
  const [estado, setEstado] = useState<EstadoFiltro>(DEFAULT_ESTADO);
  const aprobacion = readAprobacionFromUrl(searchParams.get("aprobacion"));
  const [agenteId, setAgenteId] = useState("todos");
  const [tipoId, setTipoId] = useState("todos");
  const [busqueda, setBusqueda] = useState("");
  const [filtroPorVencer, setSoloPorVencer] = useState(false);
  const soloPorVencer = filtroPorVencer && aprobacion !== "programada" && aprobacion !== "borrador";

  const cambiarAprobacion = useCallback((valor: AprobacionFiltro) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (valor === DEFAULT_APROB) next.delete("aprobacion");
      else next.set("aprobacion", valor);
      return next;
    });
    if (valor === "programada" || valor === "borrador") setSoloPorVencer(false);
  }, [setSearchParams]);

  const [open, setOpen] = useState(false);
  const [initial, setInitial] = useState<Partial<TarifaInput> | undefined>();
  const [editId, setEditId] = useState<string | undefined>();
  const [tarifaAEliminar, guardarTarifaAEliminar] = useState<CosteoTarifaRow | null>(null);
  const aEliminar = tarifaAEliminar?.organization_id === organizationId ? tarifaAEliminar : null;
  const [viewMode, setViewMode] = useState<ViewMode>(readViewMode);
  const changeView = useCallback((v: ViewMode) => {
    setViewMode(v);
    safeLocalStorage.setItem(STORAGE_KEYS.tarifasViewMode, v);
  }, []);

  const tarifaFilters = useMemo(
    () => ({
      estado,
      agenteId: agenteId === "todos" ? undefined : agenteId,
      tipoContenedorId: tipoId === "todos" ? undefined : tipoId,
      rutaId: rutaIdFromUrl,
    }),
    [estado, agenteId, tipoId, rutaIdFromUrl],
  );

  const { data: tarifas = [], isLoading, isFetching, isError, refetch } = useCosteoTarifas(tarifaFilters);
  const { eliminar } = useCosteoTarifaMutations();
  const { tarifasFiltradas, pendientesCount, programadasCount } = useMemo(
    () => seleccionarTarifasCatalogo(tarifas, { aprobacion, busqueda, soloPorVencer }, todayLocalISO()),
    [tarifas, aprobacion, busqueda, soloPorVencer],
  );

  const activeFiltersCount =
    Number(aprobacion !== DEFAULT_APROB) +
    Number(estado !== DEFAULT_ESTADO) +
    Number(agenteId !== "todos") +
    Number(tipoId !== "todos") +
    Number(soloPorVencer) +
    Number(Boolean(rutaIdFromUrl)) +
    Number(busqueda.trim() !== "");
  const hasActiveFilters = activeFiltersCount > 0;

  const activeKpi: "pendientes" | "porVencer" | null =
    aprobacion === "borrador" ? "pendientes" : soloPorVencer ? "porVencer" : null;

  const clearAll = useCallback(() => {
    setEstado(DEFAULT_ESTADO);
    setAgenteId("todos");
    setTipoId("todos");
    setBusqueda("");
    setSoloPorVencer(false);
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete("ruta");
      next.delete("aprobacion");
      return next;
    }, { replace: true });
  }, [setSearchParams]);

  const clearRutaUrl = useCallback(() => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete("ruta");
      return next;
    }, { replace: true });
  }, [setSearchParams]);

  const openFormFrom = useCallback((id: string | undefined, init: Partial<TarifaInput> | undefined) => {
    setEditId(id);
    setInitial(init);
    setOpen(true);
  }, []);

  const findTarifa = useCallback(
    (id: string): CosteoTarifaRow | undefined => tarifas.find((x) => x.id === id),
    [tarifas],
  );
  const setAEliminar = useCallback((id: string | null) => {
    guardarTarifaAEliminar(id ? findTarifa(id) ?? null : null);
  }, [findTarifa]);
  const duplicar = useCallback((id: string) => {
    const t = findTarifa(id);
    if (t) openFormFrom(undefined, { ...buildInitialFromTarifa(t), vigente_desde: todayLocalISO() });
  }, [findTarifa, openFormFrom]);
  const editar = useCallback((id: string) => {
    const t = findTarifa(id);
    if (t) openFormFrom(id, buildInitialFromTarifa(t));
  }, [findTarifa, openFormFrom]);
  const nuevo = useCallback(
    () => openFormFrom(undefined, rutaIdFromUrl && UUID_RE.test(rutaIdFromUrl) ? { ruta_id: rutaIdFromUrl } : undefined),
    [openFormFrom, rutaIdFromUrl],
  );

  const onFilterPendientes = useCallback(() => {
    setSoloPorVencer(false);
    setEstado(DEFAULT_ESTADO);
    cambiarAprobacion("borrador");
  }, [cambiarAprobacion]);
  const onFilterPorVencer = useCallback(() => {
    cambiarAprobacion(DEFAULT_APROB);
    setEstado(DEFAULT_ESTADO);
    setSoloPorVencer(true);
  }, [cambiarAprobacion]);

  return {
    rutaIdFromUrl, clearRutaUrl,
    tarifas, tarifasFiltradas, isLoading, isFetching, isError, refetch,
    pendientesCount, programadasCount,
    estado, setEstado, aprobacion, setAprobacion: cambiarAprobacion,
    agenteId, setAgenteId, tipoId, setTipoId, busqueda, setBusqueda,
    soloPorVencer, setSoloPorVencer, activeFiltersCount, hasActiveFilters,
    clearAll, activeKpi, onFilterPendientes, onFilterPorVencer,
    viewMode, changeView,
    open, setOpen, initial, editId, nuevo, editar, duplicar,
    aEliminar, setAEliminar, eliminar,
  };
}

export { DEFAULT_APROB, DEFAULT_ESTADO };
