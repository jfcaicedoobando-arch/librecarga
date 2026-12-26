/**
 * Barra de filtros de la matriz de tarifas marítimas.
 * v13.135.52: sin Card wrapper, búsqueda prominente, selects sm.
 */
import SearchInput from "@/components/shared/SearchInput";
import { Button } from "@/components/ui/button";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { LayoutList, Rows3, X } from "lucide-react";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { EstadoFiltro, AprobacionFiltro } from "../routes/CosteoTarifas.helpers";
import type { ViewMode } from "../routes/useCosteoTarifasPageState";
import { agruparTiposParaSelector } from "@/features/catalogos";

interface OpcionId { id: string; nombre?: string; name?: string }

interface Props {
  estado: EstadoFiltro;
  onEstadoChange: (v: EstadoFiltro) => void;
  aprobacion: AprobacionFiltro;
  onAprobacionChange: (v: AprobacionFiltro) => void;
  agenteId: string;
  onAgenteChange: (v: string) => void;
  tipoId: string;
  onTipoChange: (v: string) => void;
  busqueda: string;
  onBusquedaChange: (v: string) => void;
  agentes: OpcionId[];
  tipos: OpcionId[];
  counts: { pendientes: number; programadas: number };
  onClearAll: () => void;
  hasActiveFilters: boolean;
  total: number;
  viewMode: ViewMode;
  onViewModeChange: (view: ViewMode) => void;
}

export function CosteoTarifasFiltros({
  estado, onEstadoChange,
  aprobacion, onAprobacionChange,
  agenteId, onAgenteChange, tipoId, onTipoChange,
  busqueda, onBusquedaChange,
  agentes, tipos, counts, onClearAll, hasActiveFilters,
  total, viewMode, onViewModeChange,
}: Props) {
  return (
    <div className="flex flex-wrap items-center gap-2 border-y py-3 short:py-2">
      <div className="relative w-full md:min-w-[260px] md:max-w-md md:flex-1">
        <SearchInput
          id="filtro-buscar"
          value={busqueda}
          onChange={onBusquedaChange}
          placeholder="Buscar ruta, agente o naviera"
          inputClassName="pr-11 md:h-9"
          aria-label="Buscar tarifas por puerto, ruta, agente o naviera"
        />
        {busqueda && (
          <Button
            variant="ghost"
            size="icon"
            type="button"
            onClick={() => onBusquedaChange("")}
            className="absolute right-0 top-1/2 -translate-y-1/2 text-muted-foreground md:h-9 md:w-9"
            aria-label="Limpiar búsqueda"
          >
            <X className="size-4" aria-hidden />
          </Button>
        )}
      </div>

      <Select value={aprobacion} onValueChange={(v) => onAprobacionChange(v as AprobacionFiltro)}>
        <SelectTrigger className="min-h-11 md:h-9 md:min-h-0 w-auto gap-1.5" aria-label="Filtrar por aprobación">
          <span className="text-body-sm text-muted-foreground">Aprobación:</span>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="todas">Todas</SelectItem>
          <SelectItem value="borrador">Pendientes{counts.pendientes > 0 ? ` (${counts.pendientes})` : ""}</SelectItem>
          <SelectItem value="vigente">Aprobadas</SelectItem>
          <SelectItem value="programada">Programadas ({counts.programadas})</SelectItem>
          <SelectItem value="rechazada">Rechazadas</SelectItem>
        </SelectContent>
      </Select>

      <Select value={estado} onValueChange={(v) => onEstadoChange(v as EstadoFiltro)}>
        <SelectTrigger className="min-h-11 md:h-9 md:min-h-0 w-auto gap-1.5" aria-label="Filtrar por vigencia">
          <span className="text-body-sm text-muted-foreground">Vigencia:</span>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="todas">Todas</SelectItem>
          <SelectItem value="vigente">Vigentes hoy</SelectItem>
          <SelectItem value="vencida">Vencidas</SelectItem>
          <SelectItem value="reemplazada">Reemplazadas</SelectItem>
        </SelectContent>
      </Select>

      <Select value={agenteId} onValueChange={onAgenteChange}>
        <SelectTrigger className="min-h-11 md:h-9 md:min-h-0 w-auto gap-1.5" aria-label="Filtrar por agente">
          <span className="text-body-sm text-muted-foreground">Agente:</span>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="todos">Todos</SelectItem>
          {agentes.map((a) => (
            <SelectItem key={a.id} value={a.id}>{a.nombre ?? a.name}</SelectItem>
          ))}
        </SelectContent>
      </Select>

      <Select value={tipoId} onValueChange={onTipoChange}>
        <SelectTrigger className="min-h-11 md:h-9 md:min-h-0 w-auto gap-1.5" aria-label="Filtrar por tipo de contenedor">
          <span className="text-body-sm text-muted-foreground">Tipo de contenedor:</span>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="todos">Todos</SelectItem>
          {agruparTiposParaSelector(tipos, tipoId === "todos" ? undefined : tipoId).map((t) => (
            <SelectItem key={t.id} value={t.id}>{t.name ?? t.nombre}</SelectItem>
          ))}
        </SelectContent>
      </Select>

      {hasActiveFilters && (
        <Button variant="ghost" size="sm" onClick={onClearAll} className="min-h-11 md:h-9 md:min-h-0 text-body-sm">
          <X className="size-4 mr-1" />Limpiar filtros
        </Button>
      )}

      <div className="ml-auto flex items-center gap-3">
        <span className="whitespace-nowrap text-body-sm text-muted-foreground tabular-nums">
          {total} {total === 1 ? "tarifa" : "tarifas"}
        </span>
        <ToggleGroup
          type="single"
          value={viewMode}
          onValueChange={(value) => value && onViewModeChange(value as ViewMode)}
          aria-label="Modo de vista"
        >
          <ToggleGroupItem value="agrupada" aria-label="Vista agrupada por ruta" className="min-h-11 md:h-8 md:min-h-0 px-3 text-body-sm">
            <Rows3 className="mr-1 size-4" />Agrupada
          </ToggleGroupItem>
          <ToggleGroupItem value="tabla" aria-label="Vista tabla plana" className="min-h-11 md:h-8 md:min-h-0 px-3 text-body-sm">
            <LayoutList className="mr-1 size-4" />Tabla
          </ToggleGroupItem>
        </ToggleGroup>
      </div>
    </div>
  );
}
