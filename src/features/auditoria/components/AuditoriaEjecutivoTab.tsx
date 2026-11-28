/**
 * Vista ejecutiva del módulo de Auditoría — compositor delgado.
 *
 * Pensada para el director general / dirección de operaciones: NO lista
 * hallazgos individuales; expone salud operativa, distribuciones y rankings
 * accionables. La pestaña "Detalle operativo" sigue conservando el desglose
 * tradicional para los operadores.
 */
import { lazy, Suspense } from "react";
import { usePermissions } from "@/hooks/shared";
import { ChartSkeleton } from "@/components/shared/ChartSkeleton";
import { ListSkeleton } from "@/components/shared/states/ListSkeleton";
import type { AuditoriaEjecutivoData } from "@/features/auditoria/hooks";
import { useAutoCapturarSnapshot } from "@/features/auditoria/hooks";
import { AuditoriaOperadoresCard } from "./AuditoriaOperadoresCard";
import { AuditoriaRiesgoFinancieroCard } from "./AuditoriaRiesgoFinancieroCard";
import { EjecutivoScoreCard } from "./ejecutivo/EjecutivoScoreCard";
import { EjecutivoAtencionCard } from "./ejecutivo/EjecutivoAtencionCard";
import { EjecutivoAlertasUrgencia } from "./ejecutivo/EjecutivoAlertasUrgencia";
import { EjecutivoDistribucionRow } from "./ejecutivo/EjecutivoDistribucionRow";
import { EjecutivoPorReglaGrid } from "./ejecutivo/EjecutivoPorReglaGrid";

// Lazy: difiere recharts (~95 KB gzip) fuera del TTI de la pestaña ejecutiva.
const AuditoriaTendenciaChart = lazy(() =>
  import("./AuditoriaTendenciaChart").then((m) => ({ default: m.AuditoriaTendenciaChart })),
);

interface Props {
  data: AuditoriaEjecutivoData;
  /** Permite saltar a la pestaña de detalle con un filtro pre-aplicado. */
  onDrillDown?: (filtro: {
    severidad?: "critico" | "alto" | "medio";
    cliente?: string;
    etapa?: string;
    soloVencidos?: boolean;
  }) => void;
}

export function AuditoriaEjecutivoTab({ data, onDrillDown }: Props) {
  const { isAdmin, canEditOperations } = usePermissions();
  // Captura idempotente del snapshot del día (UNIQUE org+fecha en BD), sólo con permiso de escritura.
  useAutoCapturarSnapshot(!data.isLoading && (isAdmin || canEditOperations));

  if (data.isLoading) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <ListSkeleton rows={3} variant="card" className="md:col-span-2" />
          <ListSkeleton rows={2} variant="card" />
        </div>
        <ListSkeleton rows={5} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <EjecutivoScoreCard
          score={data.score}
          scoreEstado={data.scoreEstado}
          porSeveridad={data.porSeveridad}
          regresion7d={data.regresion7d}
          onDrillSeveridad={(sev) => onDrillDown?.({ severidad: sev })}
        />

        <EjecutivoAtencionCard
          porcentajeAtendidos={data.porcentajeAtendidos}
          totalRevisados={data.totalRevisados}
          totalPendientes={data.totalPendientes}
          edadPromediaPendientesDias={data.edadPromediaPendientesDias}
        />
      </div>

      <EjecutivoAlertasUrgencia
        pendientesVencidos={data.pendientesVencidos}
        pendientesUrgentesPorEta={data.pendientesUrgentesPorEta}
        onRevisarVencidos={() => onDrillDown?.({ soloVencidos: true })}
      />

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <AuditoriaRiesgoFinancieroCard
          total={data.riesgoFinancieroMxn}
          porRegla={data.riesgoPorRegla}
        />
        <Suspense fallback={<ChartSkeleton height={300} />}>
          <AuditoriaTendenciaChart />
        </Suspense>
      </div>

      <AuditoriaOperadoresCard
        mttrHoras={data.mttrHoras}
        ranking={data.rankingOperadores}
        rankingRevisores={data.rankingRevisores}
      />

      <EjecutivoDistribucionRow
        porEtapa={data.porEtapa}
        topClientes={data.topClientes}
        onDrillEtapa={(etapa) => onDrillDown?.({ etapa })}
        onDrillCliente={(cliente) => onDrillDown?.({ cliente })}
      />

      <EjecutivoPorReglaGrid porRegla={data.porRegla} />
    </div>
  );
}
