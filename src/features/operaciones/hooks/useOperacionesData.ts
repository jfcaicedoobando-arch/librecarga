import { useOrgActiva } from "@/hooks/shared";
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query";
import { fetchOperacionesStats } from "@/features/operaciones/services";
import type {
  CargaRiesgo, ClienteCarga, DesgloseEstados, EmbarquesPorEstado, ServerOperador, ServerStats,
} from "../services/operacionesTypes";

export type {
  CargaRiesgo, ClienteCarga, DesgloseEstados, EmbarquesPorEstado, EmbarquesPorEstadoBucket, EstadoUiKey, NivelRiesgo,
} from "../services/operacionesTypes";

export const MAX_CONTENEDORES = 150;

export interface OperadorData {
  nombre: string;
  cargasActivas: number;
  contenedores: number;
  cargasEsteMes: number;
  profit: number;
  demoras: number;
  criticos: number;
  enPuerto: number;
  porArribar: number;
  clientes: string[];
  clientesDesglose: ClienteCarga[];
  desgloseEstados: DesgloseEstados;
  cargasEnRiesgo: CargaRiesgo[];
  historicoCreadosPorMes: { mes: string; valor: number }[];
  historicoLlegadosPorMes: { mes: string; valor: number }[];
  embarquesPorEstado: EmbarquesPorEstado;
}

export interface HistoricoMes {
  mes: string;
  creadas: number;
  llegadas: number;
}

export interface OperacionesGlobal {
  totalActivas: number;
  /** TEU (40'/45' cuentan 2). */
  totalContenedores: number;
  /** Piezas físicas de `embarque_contenedores`. */
  totalContenedoresFisicos: number;
  totalEsteMes: number;
  totalProfit: number;
  totalDemoras: number;
  totalCriticos: number;
  totalEnPuerto: number;
  totalPorArribar: number;
  activasHoy: number;
  historicoCreadosPorMes: HistoricoMes[];
  llegadasEsteMes: number;
  creadasEsteMes: number;
  cargasEnRiesgo: CargaRiesgo[];
}

const EMPTY_DESGLOSE: DesgloseEstados = {
  Confirmado: 0, "En Tránsito": 0, Llegada: 0, "En Proceso": 0, Cerrado: 0,
};

const EMPTY_GLOBAL: OperacionesGlobal = {
  totalActivas: 0, totalContenedores: 0, totalContenedoresFisicos: 0, totalEsteMes: 0, totalProfit: 0,
  totalDemoras: 0, totalCriticos: 0, totalEnPuerto: 0, totalPorArribar: 0,
  activasHoy: 0, historicoCreadosPorMes: [], llegadasEsteMes: 0, creadasEsteMes: 0,
  cargasEnRiesgo: [],
};

function buildGlobal(stats: ServerStats | undefined, operadores: OperadorData[]): OperacionesGlobal {
  if (!stats?.global) return EMPTY_GLOBAL;
  const g = stats.global;
  const n = (v: unknown) => Number(v ?? 0);
  const historicoGlobal = stats.historicoGlobal ?? [];
  const ultimo = historicoGlobal[historicoGlobal.length - 1];
  return {
    totalActivas: n(g.totalActivas),
    totalContenedores: n(g.totalContenedores),
    totalContenedoresFisicos: n(g.totalContenedoresFisicos),
    totalEsteMes: n(g.totalEsteMes),
    totalProfit: n(g.totalProfit),
    totalDemoras: n(g.totalDemoras),
    totalCriticos: n(g.totalCriticos),
    totalEnPuerto: n(g.totalEnPuerto),
    totalPorArribar: n(g.totalPorArribar),
    activasHoy: n(g.activasHoy),
    historicoCreadosPorMes: historicoGlobal,
    creadasEsteMes: ultimo?.creadas ?? 0,
    llegadasEsteMes: ultimo?.llegadas ?? 0,
    cargasEnRiesgo: operadores.flatMap((o) => o.cargasEnRiesgo),
  };
}

/**
 * Mapper puro de un operador crudo del RPC a la forma que consume la UI.
 * Extraído para bajar la complejidad ciclomática del hook principal (antes 15).
 */
function mapOperador(op: ServerOperador): OperadorData {
  const n = (v: unknown) => Number(v ?? 0);
  const historico = op.historico ?? [];
  const clientesDesglose = op.clientesDesglose ?? [];
  return {
    nombre: op.nombre,
    cargasActivas: n(op.cargasActivas),
    contenedores: n(op.contenedores),
    cargasEsteMes: n(op.cargasEsteMes),
    profit: n(op.profit),
    demoras: n(op.demoras),
    criticos: n(op.criticos),
    enPuerto: n(op.enPuerto),
    porArribar: n(op.porArribar),
    clientes: clientesDesglose.map((c) => c.nombre),
    clientesDesglose,
    desgloseEstados: { ...EMPTY_DESGLOSE, ...op.desgloseEstados },
    cargasEnRiesgo: op.cargasEnRiesgo ?? [],
    historicoCreadosPorMes: historico.map((h) => ({ mes: h.mes, valor: h.creados })),
    historicoLlegadosPorMes: historico.map((h) => ({ mes: h.mes, valor: h.llegados })),
    embarquesPorEstado: op.embarquesPorEstado ?? {},
  };
}

/**
 * Operaciones data — powered by server-side RPC `operaciones_stats()`.
 * Replaces previous approach of downloading ALL embarques and aggregating client-side.
 */
export function useOperacionesData() {
  const { organizationId } = useOrgActiva();
  const { data: stats, isLoading, isError, refetch } = useQuery({
    queryKey: queryKeys.operaciones.stats(organizationId),
    queryFn: fetchOperacionesStats,
    enabled: Boolean(organizationId),
    staleTime: 60_000,
  });

  const operadores = useMemo<OperadorData[]>(
    () => (stats?.operadores ?? []).map(mapOperador),
    [stats],
  );

  const global = useMemo<OperacionesGlobal>(() => buildGlobal(stats, operadores), [stats, operadores]);

  return {
    isLoading,
    isError,
    refetch,
    operadores,
    global,
    meses6Labels: stats?.mesesLabels ?? [],
  };
}
