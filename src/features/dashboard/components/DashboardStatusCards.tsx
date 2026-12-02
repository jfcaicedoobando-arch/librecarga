import type { EstadoFiltro } from "@/features/dashboard/hooks";
import { TimelineEstadosCard } from "./statusCards/TimelineEstadosCard";
import { ArribosCard, type ArribosEsteMes } from "./statusCards/ArribosCard";

interface Props {
  conteoPorEstado: Record<EstadoFiltro, number>;
  totalActivos: number;
  isLoading: boolean;
  arribosEsteMes: ArribosEsteMes;
  hideFinancials?: boolean;
  rutaEmbarques?: string;
}

export function DashboardStatusCards({
  conteoPorEstado,
  isLoading,
  arribosEsteMes,
  hideFinancials = false,
  rutaEmbarques = "/embarques",
}: Props) {
  return (
    <div className="space-y-4">
      <TimelineEstadosCard conteoPorEstado={conteoPorEstado} isLoading={isLoading} rutaEmbarques={rutaEmbarques} />
      <ArribosCard arribosEsteMes={arribosEsteMes} isLoading={isLoading} hideFinancials={hideFinancials} />
    </div>
  );
}
