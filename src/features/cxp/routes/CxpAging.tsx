/** Antigüedad CxP por proveedor y moneda; la fecha reclasifica los saldos actuales. */
import { useMemo, useState } from "react";
import { LayoutList, Download } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { PageHeader } from "@/components/shared/PageHeader";
import { PageContainer } from "@/components/shared/PageContainer";
import { ResponsiveDataTable } from "@/components/shared/dataTable/ResponsiveDataTable";
import { FilteredListEmptyState } from "@/components/empty/FilteredListEmptyState";

import { buildCxpAgingColumns } from "@/features/cxp/components/cxpAgingColumns";
import { useCxpAging } from "@/features/cxp/hooks/useCxpAging";
import { UnifiedFiltersBar } from "@/components/shared/filters/UnifiedFiltersBar";
import { useClientPagedList } from "@/hooks/shared/useClientPagedList";
import { useDocumentTitle } from "@/hooks/shared/useDocumentTitle";
import { CXP_AGING_ALCANCE, type CxpAgingRow } from "@/features/cxp/services/cxpAging";

import { AgingDrillDownDialog } from "@/features/cxp/components/AgingDrillDownDialog";
import type { CubetaAging } from "@/features/cxp/domain/agingBuckets";
import { todayLocalISO } from "@/lib/date/today";
import { exportarCxpAgingCsv } from "@/features/cxp/services/cxpAgingExport";
import { AgingMonedaFechaBar } from "@/components/shared/aging/AgingMonedaFechaBar";
import { Link } from "react-router";
import { FileSpreadsheet } from "lucide-react";
import {
  CUBETAS_AGING, CUBETA_LABELS_LARGAS, CUBETA_TONO_KPI,
} from "@/lib/aging/buckets";

import { AgingKpiBucket } from "@/components/shared/kpi/AgingKpiBucket";
import { TABLE_DENSITY } from "@/components/shared/dataTable/tableTokens";
import { FILTRO_ANCHO } from "@/lib/ui/filterWidths";
import { AgingMobileCard } from "@/components/shared/aging/AgingMobileCard";
import { FILTROS_AGING, ORDEN_SALDOS, filtrarPorCubeta, type FiltrosAging } from "@/lib/aging/list";
import { cubetaDesdeFiltro } from "@/lib/aging/reportScope";

export default function CxpAging() {
  useDocumentTitle("Antigüedad de compras");
  const [fecha, setFecha] = useState<string>(() => todayLocalISO());
  const aging = useCxpAging(fecha);
  const { rowsFiltradas, isLoading, totales, monedas, monedaActiva, setMoneda } = aging;
  const reporteDisponible = !isLoading && !aging.error;
  const columns = useMemo(() => buildCxpAgingColumns(), []);
  const [drilldown, setDrilldown] = useState<{ prov: CxpAgingRow; cubeta: CubetaAging | "todas" } | null>(null);

  const paged = useClientPagedList<CxpAgingRow, FiltrosAging>({
    data: rowsFiltradas,
    isLoading,
    defaultFilters: FILTROS_AGING,
    filterLabels: { cubeta: "Con saldo en" },
    defaultSort: { key: "saldo", dir: "desc" },
    searchAccessor: (r) => r.proveedor_nombre,
    filterPredicate: filtrarPorCubeta,
    sorters: {
      proveedor: (a, b) => a.proveedor_nombre.localeCompare(b.proveedor_nombre),
      ...ORDEN_SALDOS,
    },
  });

  return (
    <PageContainer width="wide">
      <PageHeader
        icon={<LayoutList className="h-6 w-6 text-accent" />}
        title="Antigüedad de saldos"
        description={`Saldos por proveedor agrupados por días de vencimiento (${monedaActiva}).`}
        actions={
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" asChild>
              <Link to="/reportes/cartera">
                <FileSpreadsheet className="h-4 w-4 mr-2" /> Reporte contable
              </Link>
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => reporteDisponible && exportarCxpAgingCsv(paged.filteredRows, monedaActiva, fecha, { search: paged.search, cubeta: paged.filters.cubeta })}
              disabled={paged.filteredCount === 0 || !reporteDisponible}
            >
              <Download className="h-4 w-4 mr-2" /> Exportar CSV
            </Button>
          </div>
        }
      />

      <AgingMonedaFechaBar
        monedas={monedas}
        monedaActiva={monedaActiva}
        onMonedaChange={setMoneda}
        fecha={fecha}
        onFechaChange={setFecha}
        idFecha="aging-cxp-corte"
        fechaLabel="Fecha para antigüedad"
      />

      <p className="text-body-sm text-muted-foreground">{CXP_AGING_ALCANCE}</p>

      {reporteDisponible && <p className="text-body-sm font-medium">Totales de {monedaActiva} para todos los proveedores</p>}
      {reporteDisponible && <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
        {CUBETAS_AGING.map((b) => (
          <AgingKpiBucket
            key={b}
            label={CUBETA_LABELS_LARGAS[b]}
            value={totales[b]}
            moneda={monedaActiva}
            tone={totales[b] > 0 ? CUBETA_TONO_KPI[b] : "default"}
          />
        ))}
      </div>}

      <UnifiedFiltersBar
        search={paged.search}
        onSearchChange={paged.setSearch}
        searchPlaceholder="Buscar proveedor…"
        primary={
          <Select value={paged.filters.cubeta} onValueChange={(v) => paged.setFilter("cubeta", v)}>
            <SelectTrigger className={FILTRO_ANCHO.md} aria-label="Cubeta">
              <SelectValue placeholder="Con saldo en" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todas">Todas las cubetas</SelectItem>
              <SelectItem value="vigente">Solo vigente</SelectItem>
              <SelectItem value="1_30">1-30 días</SelectItem>
              <SelectItem value="31_60">31-60 días</SelectItem>
              <SelectItem value="61_90">61-90 días</SelectItem>
              <SelectItem value="mas_90">+90 días</SelectItem>
            </SelectContent>
          </Select>
        }
        chips={paged.activeChips}
        activeCount={paged.activeCount}
        onClearAll={paged.resetAll}
      />

      {reporteDisponible && <p className="text-body-sm text-muted-foreground">
        CSV: {paged.filteredCount} proveedores con los filtros actuales, en todas las páginas. Cada fila incluye el saldo de todas sus cubetas.
      </p>}
      <Card>
        <CardContent className="p-0">
          <ResponsiveDataTable<CxpAgingRow>
            columns={columns}
            data={paged.rows}
            isLoading={paged.isLoading}
            isError={!!aging.error}
            onRetry={() => void aging.refetch()}
            rowKey={(r) => r.proveedor_id}
            sortMode="server"
            controlledSort={paged.controlledSort}
            onSortChange={paged.setSort}
            pagination={paged.pagination}
            onRowClick={(r) => setDrilldown({ prov: r, cubeta: cubetaDesdeFiltro(paged.filters.cubeta) })}
            getRowAriaLabel={(r) => `Ver facturas con saldo de ${r.proveedor_nombre}`}
            emptyState={<FilteredListEmptyState
              filtered={paged.activeCount > 0} onClearFilters={paged.resetAll}
              message={`Sin saldos pendientes por pagar en ${monedaActiva}.`}
              hint="No hay facturas de proveedor con saldo abierto en esta moneda."
              filteredHint={`Prueba otra búsqueda o limpia los filtros para ver los saldos en ${monedaActiva}. Se conserva la fecha para antigüedad.`}
            />}
            striped
            hoverable
            density={TABLE_DENSITY.embebida}
            mobileCard={(r) => <AgingMobileCard row={r} nombre={r.proveedor_nombre} />}

          />
        </CardContent>
      </Card>

      <AgingDrillDownDialog
        open={!!drilldown}
        onOpenChange={(o) => !o && setDrilldown(null)}
        proveedor={drilldown?.prov ?? null}
        cubetaInicial={drilldown?.cubeta ?? "todas"}
        fechaReferencia={fecha}
      />
    </PageContainer>
  );
}
