/**
 * Panel lateral con el desglose cotizado vs real de un embarque a nivel de
 * partidas (renglones), invocado desde /compras/conciliacion. Sub-secciones
 * viven en `./ConciliacionDetalleSections` para respetar el techo Power of 10.
 */
import { useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import {
  calcularResumenPorEstatus,
  calcularResumenPorMoneda,
} from "@/features/embarques/services/reconciliacionCostos";
import type { EmbarqueConciliacion } from "@/features/compras/services/conciliacionEmbarques";
import { useConciliacionDetalleSheet } from "@/features/compras/hooks/useConciliacionDetalleSheet";
import { CuerpoTabla, HeaderPanel, ResumenGrid } from "./ConciliacionDetalleSections";

interface Props {
  embarque: EmbarqueConciliacion | null;
  onClose: () => void;
}

export function ConciliacionDetalleSheet({ embarque, onClose }: Props) {
  const navigate = useNavigate();
  const embarqueId = embarque?.embarque_id ?? null;

  const {
    filas, isLoading, error, refetch,
    huerfanas, huerfanasCargando, huerfanasError,
  } = useConciliacionDetalleSheet(embarqueId);

  const resumenEstatus = useMemo(() => calcularResumenPorEstatus(filas), [filas]);
  const totalesPorMoneda = useMemo(() => calcularResumenPorMoneda(filas), [filas]);

  const [expandidos, setExpandidos] = useState<Set<string>>(new Set());
  const toggle = (id: string) => {
    setExpandidos((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <Sheet open={Boolean(embarque)} onOpenChange={(open) => { if (!open) onClose(); }}>
      <SheetContent side="right" className="w-full sm:max-w-4xl overflow-y-auto overscroll-contain">
        {embarque && (
          <>
            <HeaderPanel embarque={embarque} onOpenEmbarque={() => navigate(`/embarques/${embarque.embarque_id}`)} />
            {isLoading ? (
              <div role="status"><EmptyStateInline loading message="Cargando resumen de conciliación…" /></div>
            ) : !error && (
              <ResumenGrid
                totalesPorMoneda={totalesPorMoneda}
                resumenEstatus={resumenEstatus}
                huerfanas={huerfanasError ? undefined : huerfanas}
                huerfanasCargando={huerfanasCargando}
              />
            )}
            <div className="mt-4">
              <CuerpoTabla
                isLoading={isLoading}
                error={error}
                onRetry={() => refetch()}
                filas={filas}
                expandidos={expandidos}
                onToggle={toggle}
                costosHref={`/embarques/${encodeURIComponent(embarque.embarque_id)}?tab=costos`}
                totalesPorMoneda={totalesPorMoneda}
              />
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
