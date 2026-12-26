/**
 * Card con búsqueda + filtros de la vista de Oportunidades.
 * El sheet móvil tiene su propio estado local y sólo se monta en móvil.
 */
import { useState } from "react";
import { ChevronDown, ChevronRight, RotateCcw, SlidersHorizontal, X } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { MobileFiltersSheet } from "@/components/shared/MobileFiltersSheet";
import SearchInput from "@/components/shared/SearchInput";
import OportunidadesFiltersBar from "@/features/crm/components/OportunidadesFiltersBar";
import OportunidadesViewChips from "@/features/crm/components/OportunidadesViewChips";
import { FILTROS_DEFAULT, type OportunidadesFiltros } from "@/features/crm/components/oportunidadesFiltersTypes";
import { useIsMobile } from "@/hooks/shared/useIsMobile";
import type { CrmEtapaRow } from "@/features/crm/hooks";

interface Props {
  search: string;
  onSearchChange: (v: string) => void;
  filtros: OportunidadesFiltros;
  onFiltrosChange: (v: OportunidadesFiltros) => void;
  /** Estado del panel de escritorio (colapsable). */
  filtersOpen: boolean;
  onFiltersOpenChange: (v: boolean) => void;
  etapas: CrmEtapaRow[];
  vendedores: { id: string; email: string }[];
  activos: number;
  clienteIdFiltro?: string | null;
  clienteNombreFiltro?: string | null;
  onClearClienteId?: () => void;
}

export default function OportunidadesFiltersSection({
  search, onSearchChange, filtros, onFiltrosChange,
  filtersOpen, onFiltersOpenChange, etapas, vendedores, activos,
  clienteIdFiltro, clienteNombreFiltro, onClearClienteId,
}: Props) {
  const isMobile = useIsMobile();
  const [sheetOpen, setSheetOpen] = useState(false);
  const hayAlgoActivo = activos > 0 || search.trim() !== "" || Boolean(clienteIdFiltro);
  const limpiarTodo = () => {
    onFiltrosChange(FILTROS_DEFAULT);
    if (search) onSearchChange("");
    if (clienteIdFiltro) onClearClienteId?.();
  };

  return (
    <Card aria-label="Filtros de oportunidades">
      <CardContent className="p-3 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <OportunidadesViewChips value={filtros} onChange={onFiltrosChange} />
          {clienteIdFiltro && (
            <Badge variant="secondary" className="gap-1.5 py-1 pl-2.5 pr-1 text-body-sm">
              <span>Cliente: {clienteNombreFiltro || "seleccionado"}</span>
              {onClearClienteId && (
                <button
                  type="button"
                  onClick={onClearClienteId}
                  aria-label="Quitar filtro de cliente"
                  className="inline-flex min-h-11 min-w-11 md:min-h-0 md:min-w-0 md:h-6 md:w-6 items-center justify-center rounded-full hover:bg-muted-foreground/20 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <X className="size-3.5" aria-hidden />
                </button>
              )}
            </Badge>
          )}
        </div>
        {/* Mobile */}
        <div className="space-y-2 md:hidden">
          <div className="flex gap-2">
            <div className="flex-1 min-w-0">
              <SearchInput value={search} onChange={onSearchChange} placeholder="Buscar…" />
            </div>
            {isMobile && (
              <MobileFiltersSheet
                open={sheetOpen}
                onOpenChange={setSheetOpen}
                title="Filtros de oportunidades"
                activeCount={activos}
                onClearAll={() => onFiltrosChange(FILTROS_DEFAULT)}
                snapshot={() => filtros}
                restore={(foto) => onFiltrosChange(foto as OportunidadesFiltros)}
              >
                <OportunidadesFiltersBar
                  etapas={etapas}
                  vendedores={vendedores}
                  value={filtros}
                  onChange={onFiltrosChange}
                />
              </MobileFiltersSheet>
            )}
          </div>
          {hayAlgoActivo && (
            <div className="flex items-center justify-between text-body-sm text-muted-foreground">
              <span>{activos > 0 ? `${activos} filtro(s) activo(s)` : "Búsqueda activa"}</span>
              <Button variant="ghost" size="sm" onClick={limpiarTodo}>
                <RotateCcw className="size-3.5 mr-1" aria-hidden />
                Limpiar
              </Button>
            </div>
          )}
        </div>
        {/* Desktop */}
        <div className="hidden md:flex md:flex-row md:gap-2 md:items-center">
          <div className="flex-1">
            <SearchInput value={search} onChange={onSearchChange} placeholder="Buscar por nombre o cliente…" />
          </div>
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5"
            aria-expanded={filtersOpen}
            onClick={() => onFiltersOpenChange(!filtersOpen)}
          >
            <SlidersHorizontal className="size-3.5" aria-hidden />
            Filtros
            {activos > 0 && <Badge variant="secondary" size="sm">{activos}</Badge>}
            {filtersOpen ? <ChevronDown className="size-4" aria-hidden /> : <ChevronRight className="size-4" aria-hidden />}
          </Button>
          {hayAlgoActivo && !filtersOpen && (
            <Button variant="ghost" size="sm" onClick={limpiarTodo}>
              <RotateCcw className="size-3.5 mr-1" aria-hidden />
              Limpiar
            </Button>
          )}
        </div>
        {filtersOpen && (
          <div className="hidden md:block space-y-2 border-t pt-2.5">
            <OportunidadesFiltersBar
              etapas={etapas}
              vendedores={vendedores}
              value={filtros}
              onChange={onFiltrosChange}
            />
            {hayAlgoActivo && (
              <Button variant="ghost" size="sm" onClick={limpiarTodo}>
                <RotateCcw className="size-3.5 mr-1" aria-hidden />
                Limpiar filtros
              </Button>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
