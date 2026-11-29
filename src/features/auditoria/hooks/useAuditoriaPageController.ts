/**
 * Controller de la página de Auditoría operativa.
 * Encapsula filtros, derivaciones (por severidad/regla) y handlers de UI
 * para que la page sea solo composición.
 */
import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { hoyMx } from "@/lib/date/mx";
import { formatFechaHoraCorta } from "@/lib/formatters/dates";
import {
  AUDITORIA_QUERY_KEY,
  useAuditoria,
} from "@/features/auditoria/hooks/useAuditoria";
import {
  useAuditoriaRevisiones,
  revisionKey,
} from "@/features/auditoria/hooks/useAuditoriaRevisiones";
import type { SeveridadAuditoria } from "@/features/auditoria/types";
import { auditoria } from "@/features/auditoria/queryKeys";
import {
  agruparPorRegla,
  contarPorSeveridad,
  filtrarHallazgos,
} from "@/features/auditoria/domain/core";

export function useAuditoriaPageController() {
  const { data, isLoading, isFetching, isError, refetch } = useAuditoria();
  const { data: revisiones } = useAuditoriaRevisiones();
  const queryClient = useQueryClient();

  const [filtroSev, setFiltroSev] = useState<SeveridadAuditoria | "todas">("todas");
  const [filtroModo, setFiltroModo] = useState<string>("todos");
  const [mostrarRevisados, setMostrarRevisados] = useState(false);

  const hallazgos = useMemo(() => data?.hallazgos ?? [], [data?.hallazgos]);

  const hallazgosVisibles = useMemo(() => {
    if (mostrarRevisados || !revisiones || revisiones.size === 0) return hallazgos;
    const hoyIso = hoyMx();
    return hallazgos.filter((h) => {
      const rev = revisiones.get(revisionKey(h));
      if (!rev) return true;
      if (rev.estado_revision === "revisado") return false;
      if (rev.snoozed_until && rev.snoozed_until >= hoyIso) return false;
      return true;
    });
  }, [hallazgos, revisiones, mostrarRevisados]);

  const revisadosCount = useMemo(() => {
    if (!revisiones || revisiones.size === 0) return 0;
    return hallazgos.filter((h) => revisiones.get(revisionKey(h))?.estado_revision === "revisado").length;
  }, [hallazgos, revisiones]);

  const hallazgosFiltrados = useMemo(
    () =>
      filtrarHallazgos(hallazgosVisibles, {
        severidad: filtroSev,
        modo: filtroModo,
      }),
    [hallazgosVisibles, filtroSev, filtroModo],
  );

  const kpiSeveridad = useMemo(
    () => contarPorSeveridad(hallazgosVisibles),
    [hallazgosVisibles],
  );

  const porRegla = useMemo(
    () => agruparPorRegla(hallazgosFiltrados),
    [hallazgosFiltrados],
  );

  const modos = useMemo(() => {
    const set = new Set(hallazgos.map((h) => h.modo).filter(Boolean));
    return Array.from(set).sort();
  }, [hallazgos]);

  const handleRecalcular = () => {
    queryClient.invalidateQueries({ queryKey: AUDITORIA_QUERY_KEY });
    queryClient.invalidateQueries({ queryKey: auditoria.pendientesCountAll });
  };

  const generadoEn = data?.generated_at
    ? formatFechaHoraCorta(data.generated_at)
    : null;

  return {
    data,
    isLoading,
    isError,
    refetch,
    isFetching,
    hallazgos,
    hallazgosVisibles,
    hallazgosFiltrados,
    revisadosCount,
    kpiSeveridad,
    porRegla,
    modos,
    filtroSev,
    filtroModo,
    mostrarRevisados,
    generadoEn,
    setFiltroSev,
    setFiltroModo,
    setMostrarRevisados,
    handleRecalcular,
  };
}
