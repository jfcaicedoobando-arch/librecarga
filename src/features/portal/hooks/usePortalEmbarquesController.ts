import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { usePortalEmbarques, usePortalClientUsers } from "@/features/portal/hooks/usePortalData";
import { calcularEstadoEmbarque } from "@/features/embarques/domain/embarque";
import { parseDateOnlyLocal } from "@/lib/date/dateOnly";

type EmbarqueRow = ReturnType<typeof usePortalEmbarques>["data"] extends ReadonlyArray<infer U> | undefined ? U : never;

const ESTADOS_CERRADOS = new Set(["Entregado", "Cerrado", "Cancelado", "EIR", "Por liquidar"]);

function etaTimestamp(eta: string | null | undefined): number | null {
  const texto = eta?.trim();
  if (!texto) return null;
  const ts = parseDateOnlyLocal(texto).getTime();
  return Number.isFinite(ts) ? ts : null;
}

function compararPorEtaPronta(
  a: { row: EmbarqueRow; estadoVisual: string },
  b: { row: EmbarqueRow; estadoVisual: string },
): number {
  const inactivoA = ESTADOS_CERRADOS.has(a.estadoVisual);
  const inactivoB = ESTADOS_CERRADOS.has(b.estadoVisual);
  if (inactivoA !== inactivoB) return inactivoA ? 1 : -1;

  const tsA = etaTimestamp(a.row.eta);
  const tsB = etaTimestamp(b.row.eta);
  if (tsA === null && tsB === null) return 0;
  if (tsA === null) return 1;
  if (tsB === null) return -1;
  // Activos: ETA más próxima primero; cerrados/entregados: más recientes primero.
  return inactivoA ? tsB - tsA : tsA - tsB;
}

function embarqueMatchesSearch(e: EmbarqueRow, estadoVisual: string, q: string): boolean {
  const ruta = `${e.puerto_origen || ""} ${e.puerto_destino || ""} ${e.aeropuerto_origen || ""} ${e.aeropuerto_destino || ""} ${e.ciudad_origen || ""} ${e.ciudad_destino || ""}`.toLowerCase();
  return (
    (e.expediente ?? "").toLowerCase().includes(q) ||
    e.cliente_nombre.toLowerCase().includes(q) ||
    ruta.includes(q) ||
    estadoVisual.toLowerCase().includes(q) ||
    (!!e.contenedor && e.contenedor.toLowerCase().includes(q))
  );
}

/**
 * Controller de la página /portal/embarques.
 * Centraliza queries (clientes vinculados + embarques), filtros (search, estado, modo)
 * y el agrupamiento por expediente. Soporta ?estado=XXX como filtro inicial vía
 * deep-link desde el dashboard.
 */
export function usePortalEmbarquesController() {
  const cuentas = usePortalClientUsers();
  const clienteIds = useMemo(() => (cuentas.data ?? []).map((cu) => cu.cliente_id), [cuentas.data]);
  const consulta = usePortalEmbarques(clienteIds);
  const { data: embarques = [], isLoading, isError, refetch } = consulta;

  const [searchParams, setSearchParams] = useSearchParams();
  const initialEstado = searchParams.get("estado") || "todos";

  const [search, setSearch] = useState("");
  const [filtroEstado, setFiltroEstadoState] = useState(initialEstado);
  const [filtroModo, setFiltroModo] = useState("todos");

  // Mantener URL en sync con el filtro de estado (limpio cuando vuelve a "todos").
  const setFiltroEstado = (val: string) => {
    setFiltroEstadoState(val);
    const next = new URLSearchParams(searchParams);
    if (val === "todos") next.delete("estado");
    else next.set("estado", val);
    setSearchParams(next, { replace: true });
  };

  // Si llega un nuevo deep-link mientras la página está montada, sincroniza.
  useEffect(() => {
    const fromUrl = searchParams.get("estado") || "todos";
    setFiltroEstadoState((prev) => (prev === fromUrl ? prev : fromUrl));
  }, [searchParams]);

  const { estados, modos } = useMemo(() => {
    const estadoSet = new Set<string>();
    const modoSet = new Set<string>();
    embarques.forEach((e) => {
      estadoSet.add(calcularEstadoEmbarque(e.modo, e.tipo, e.etd, e.eta, e.estado));
      modoSet.add(e.modo);
    });
    return { estados: Array.from(estadoSet).sort(), modos: Array.from(modoSet).sort() };
  }, [embarques]);

  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    const filtrados: Array<{ row: EmbarqueRow; estadoVisual: string }> = [];
    for (const e of embarques) {
      const estadoVisual = calcularEstadoEmbarque(e.modo, e.tipo, e.etd, e.eta, e.estado);
      if (filtroEstado !== "todos" && estadoVisual !== filtroEstado) continue;
      if (filtroModo !== "todos" && e.modo !== filtroModo) continue;
      if (search && !embarqueMatchesSearch(e, estadoVisual, q)) continue;
      filtrados.push({ row: e, estadoVisual });
    }
    filtrados.sort(compararPorEtaPronta);
    return filtrados.map((item) => item.row);
  }, [embarques, search, filtroEstado, filtroModo]);

  const grouped = useMemo(() => {
    const map = new Map<string, typeof filtered>();
    filtered.forEach((e) => {
      const key = e.expediente?.trim() ? `expediente:${e.expediente}` : `embarque:${e.id}`;
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(e);
    });
    return Array.from(map.entries());
  }, [filtered]);

  return {
    isLoading: cuentas.isLoading || isLoading,
    isError: cuentas.isError || (isError && embarques.length === 0),
    hayMas: consulta.hasNextPage,
    cargandoMas: consulta.isFetchingNextPage,
    errorCargandoMas: consulta.isFetchNextPageError,
    cargarMas: consulta.fetchNextPage,
    errorCuentas: cuentas.isError,
    refetch: cuentas.isError || cuentas.isLoading ? cuentas.refetch : refetch,
    embarques,
    filtered,
    grouped,
    estados,
    modos,
    search,
    setSearch,
    filtroEstado,
    setFiltroEstado,
    filtroModo,
    setFiltroModo,
  };
}
