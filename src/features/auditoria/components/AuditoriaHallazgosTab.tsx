import { Eye, EyeOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ListSkeleton } from "@/components/shared/states/ListSkeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { pluralS } from "@/lib/formatters";
import { AuditoriaKpis } from "@/features/auditoria/components/AuditoriaKpis";
import { HallazgosTablaPaginada } from "@/features/auditoria/components/HallazgosTablaPaginada";
import type { useAuditoriaPageController } from "@/features/auditoria/hooks";
import type { UseHallazgosTablaStateOptions } from "@/features/auditoria/hooks";
import type { HallazgoAuditoria } from "@/features/auditoria/types";

interface Props {
  c: ReturnType<typeof useAuditoriaPageController>;
  drillFilters: UseHallazgosTablaStateOptions;
  tablaKey: number;
  onFiltradosChange?: (rows: HallazgoAuditoria[]) => void;
}

export function AuditoriaHallazgosTab({ c, drillFilters, tablaKey, onFiltradosChange }: Props) {
  if (c.isLoading) {
    return (
      <div className="space-y-4">
        <ListSkeleton rows={3} variant="card" className="grid-cols-1 sm:grid-cols-3" />
        <ListSkeleton rows={6} />
      </div>
    );
  }
  if (!c.data) {
    return <div className="text-body text-muted-foreground">No se pudo cargar el reporte.</div>;
  }
  return (
    <>
      <AuditoriaKpis
        critico={c.kpiSeveridad.critico}
        alto={c.kpiSeveridad.alto}
        medio={c.kpiSeveridad.medio}
      />

      {c.ocultosCount > 0 && (
        <div className="flex items-center justify-between gap-3 rounded-md border bg-muted/30 px-3 py-2 text-body-sm">
          <span className="text-muted-foreground">
            {c.mostrarRevisados ? (
              <>
                Mostrando también{" "}
                <span className="font-semibold text-foreground">{c.ocultosCount}</span> hallazgo
                {pluralS(c.ocultosCount)} revisado{pluralS(c.ocultosCount)} o pospuesto
                {pluralS(c.ocultosCount)}.
              </>
            ) : (
              <>
                <span className="font-semibold text-foreground">{c.ocultosCount}</span> hallazgo
                {pluralS(c.ocultosCount)} revisado{pluralS(c.ocultosCount)} o pospuesto
                {pluralS(c.ocultosCount)} oculto{pluralS(c.ocultosCount)}.
              </>
            )}
          </span>
          <Button
            variant="ghost"
            size="sm"
            className="min-h-11 md:h-7 md:min-h-0 text-body-sm"
            onClick={() => c.setMostrarRevisados((v) => !v)}
          >
            {c.mostrarRevisados ? (
              <>
                <EyeOff className="mr-1 h-3.5 w-3.5" />
                Ocultar revisados
              </>
            ) : (
              <>
                <Eye className="mr-1 h-3.5 w-3.5" />
                Ver revisados
              </>
            )}
          </Button>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2">
          <span className="text-body-sm text-muted-foreground">Modo:</span>
          <Select value={c.filtroModo} onValueChange={c.setFiltroModo}>
            <SelectTrigger aria-label="Modo de transporte" className="w-[140px] min-h-11 md:h-8 md:min-h-0 text-body-sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todos</SelectItem>
              {c.modos.map((m) => (
                <SelectItem key={m} value={m}>
                  {m}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {!c.mostrarRevisados && c.ocultosCount > 0 && (
          <div className="ml-auto text-body-sm text-muted-foreground tabular-nums">
            {c.data.total_hallazgos} totales
          </div>
        )}
      </div>

      {/*
        Se pasa `hallazgosParaTabla` (filtrado por severidad/modo sin descartar
        revisados ni pospuestos) para que el filtro "Revisados" de la tabla
        funcione aunque el toggle superior esté oculto. El `key` incluye
        `mostrarRevisados` para recalcular `defaultRevision`.
      */}
      <HallazgosTablaPaginada
        key={`${tablaKey}-${c.mostrarRevisados ? "r" : "p"}`}
        hallazgos={c.hallazgosParaTabla}
        mostrarRevisadosDefault={c.mostrarRevisados}
        initialFilters={drillFilters}
        onFiltradosChange={onFiltradosChange}
      />
    </>
  );
}
