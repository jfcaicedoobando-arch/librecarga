/**
 * Filtros UI de la tabla de hallazgos de auditoría.
 * - Desktop (md+): fila flex-wrap con todos los selects.
 * - Mobile (<md): search visible + botón "Filtros (N)" abre Sheet.
 */
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import SearchInput from "@/components/shared/SearchInput";
import { MobileFiltersSheet } from "@/components/shared/MobileFiltersSheet";
import type { ReglaAuditoria, SeveridadAuditoria } from "@/features/auditoria/types";
import type { FiltroRevision, FiltroResponsable } from "@/features/auditoria/hooks";
import {
  HallazgosFiltrosSelects,
  HallazgosFiltrosFechas,
} from "./HallazgosFiltros.parts";

/**
 * Estado de filtros de hallazgos (auditoría 2026-08-18, punto 7):
 * la pantalla pasa un solo objeto en vez de 19 props sueltas.
 */
export interface HallazgosFiltrosValores {
  search: string;
  filtroRegla: ReglaAuditoria | "todas";
  filtroSev: SeveridadAuditoria | "todas";
  filtroCliente: string;
  filtroRevision: FiltroRevision;
  defaultRevision: FiltroRevision;
  selectedIds: ReadonlySet<string>;
  restoreSelection: (ids: ReadonlySet<string>) => void;
  filtroResponsable: FiltroResponsable;
  etaDesde: Date | undefined;
  etaHasta: Date | undefined;
  clientes: string[];
  hayFiltros: boolean;
  setSearch: (v: string) => void;
  setFiltroRegla: (v: ReglaAuditoria | "todas") => void;
  setFiltroSev: (v: SeveridadAuditoria | "todas") => void;
  setFiltroCliente: (v: string) => void;
  setFiltroRevision: (v: FiltroRevision) => void;
  setFiltroResponsable: (v: FiltroResponsable) => void;
  setEtaDesde: (d: Date | undefined) => void;
  setEtaHasta: (d: Date | undefined) => void;
  limpiar: () => void;
}

interface Props {
  filtros: HallazgosFiltrosValores;
  /** Conteo mostrado a la derecha: filtrados de total. */
  conteo: { filtrados: number; total: number };
}

export function HallazgosFiltros({ filtros: props, conteo }: Props) {
  const [open, setOpen] = useState(false);

  const activeCount = useMemo(() => {
    let n = 0;
    if (props.filtroRegla !== "todas") n++;
    if (props.filtroSev !== "todas") n++;
    if (props.filtroCliente && props.filtroCliente !== "todos") n++;
    if (props.filtroRevision !== props.defaultRevision) n++;
    if (props.filtroResponsable !== "todos") n++;
    if (props.etaDesde) n++;
    if (props.etaHasta) n++;
    return n;
  }, [props.filtroRegla, props.filtroSev, props.filtroCliente, props.filtroRevision, props.defaultRevision, props.filtroResponsable, props.etaDesde, props.etaHasta]);

  const SearchField = (
    <SearchInput
      aria-label="Buscar expediente"
      placeholder="Buscar expediente…"
      value={props.search}
      onChange={props.setSearch}
      className="min-w-0 flex-1 md:min-w-[200px] md:max-w-[280px]"
      inputClassName="text-body-sm md:h-8"
    />
  );

  return (
    <div className="space-y-2">
      {/* Mobile */}
      <div className="flex items-center gap-2 md:hidden">
        {SearchField}
        <MobileFiltersSheet
          open={open}
          onOpenChange={setOpen}
          title="Filtros de hallazgos"
          activeCount={activeCount}
          onClearAll={props.limpiar}
          snapshot={() => ({
            filtroRegla: props.filtroRegla,
            filtroSev: props.filtroSev,
            filtroCliente: props.filtroCliente,
            filtroRevision: props.filtroRevision,
            filtroResponsable: props.filtroResponsable,
            etaDesde: props.etaDesde,
            etaHasta: props.etaHasta,
            selectedIds: new Set(props.selectedIds),
          })}
          restore={(foto) => {
            const prev = foto as Pick<HallazgosFiltrosValores,
              "filtroRegla" | "filtroSev" | "filtroCliente" | "filtroRevision" |
              "filtroResponsable" | "etaDesde" | "etaHasta" | "selectedIds">;
            props.setFiltroRegla(prev.filtroRegla);
            props.setFiltroSev(prev.filtroSev);
            props.setFiltroCliente(prev.filtroCliente);
            props.setFiltroRevision(prev.filtroRevision);
            props.setFiltroResponsable(prev.filtroResponsable);
            props.setEtaDesde(prev.etaDesde);
            props.setEtaHasta(prev.etaHasta);
            props.restoreSelection(prev.selectedIds);
          }}
        >
          <div className="space-y-3 [&>*]:!w-full [&_[role=combobox]]:w-full">
            <HallazgosFiltrosSelects
              filtroRegla={props.filtroRegla}
              filtroSev={props.filtroSev}
              filtroCliente={props.filtroCliente}
              filtroRevision={props.filtroRevision}
              filtroResponsable={props.filtroResponsable}
              clientes={props.clientes}
              setFiltroRegla={props.setFiltroRegla}
              setFiltroSev={props.setFiltroSev}
              setFiltroCliente={props.setFiltroCliente}
              setFiltroRevision={props.setFiltroRevision}
              setFiltroResponsable={props.setFiltroResponsable}
            />
            <HallazgosFiltrosFechas
              etaDesde={props.etaDesde}
              etaHasta={props.etaHasta}
              setEtaDesde={props.setEtaDesde}
              setEtaHasta={props.setEtaHasta}
            />
          </div>
        </MobileFiltersSheet>
        <div className="ml-auto text-body-sm text-muted-foreground tabular-nums">
          <span className="font-semibold text-foreground">{conteo.filtrados}</span>/{conteo.total}
        </div>
      </div>

      {/* Desktop */}
      <div className="hidden md:flex md:flex-wrap md:items-center md:gap-2">
        {SearchField}

        <HallazgosFiltrosSelects
          filtroRegla={props.filtroRegla}
          filtroSev={props.filtroSev}
          filtroCliente={props.filtroCliente}
          filtroRevision={props.filtroRevision}
          filtroResponsable={props.filtroResponsable}
          clientes={props.clientes}
          setFiltroRegla={props.setFiltroRegla}
          setFiltroSev={props.setFiltroSev}
          setFiltroCliente={props.setFiltroCliente}
          setFiltroRevision={props.setFiltroRevision}
          setFiltroResponsable={props.setFiltroResponsable}
        />

        <HallazgosFiltrosFechas
          etaDesde={props.etaDesde}
          etaHasta={props.etaHasta}
          setEtaDesde={props.setEtaDesde}
          setEtaHasta={props.setEtaHasta}
        />

        {props.hayFiltros && (
          <Button variant="ghost" size="sm" className="h-8 text-body-sm" onClick={props.limpiar}>
            Limpiar
          </Button>
        )}

        <div className="ml-auto text-body-sm text-muted-foreground tabular-nums">
          <span className="font-semibold text-foreground">{conteo.filtrados}</span> de {conteo.total}
        </div>
      </div>
    </div>
  );
}
