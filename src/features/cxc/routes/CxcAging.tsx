/** Antigüedad CxC por cliente y moneda; la fecha reclasifica los saldos actuales. */
import { useMemo, useState } from "react";
import { LayoutList, Download, FileSpreadsheet } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { PageHeader } from "@/components/shared/PageHeader";
import { PageContainer } from "@/components/shared/PageContainer";
import { ResponsiveDataTable } from "@/components/shared/dataTable/ResponsiveDataTable";
import { CargaGuard } from "@/components/shared/states/CargaGuard";
import { FilteredListEmptyState } from "@/components/empty/FilteredListEmptyState";
import { buildCxcAgingColumns } from "@/features/cxc/components/cxcAgingColumns";
import { CxcAgingDrillDownDialog } from "@/features/cxc/components/CxcAgingDrillDownDialog";
import { useCxcAging } from "@/features/cxc/hooks/useCxcAging";
import { UnifiedFiltersBar } from "@/components/shared/filters/UnifiedFiltersBar";
import { useClientPagedList } from "@/hooks/shared/useClientPagedList";
import { useDocumentTitle } from "@/hooks/shared/useDocumentTitle";
import type { CxcAgingRow } from "@/features/cxc/services/cxcAging";
import { todayLocalISO } from "@/lib/date/today";
import { exportarCxcAgingCsv } from "@/features/cxc/services/cxcAgingExport";
import { AgingMonedaFechaBar } from "@/components/shared/aging/AgingMonedaFechaBar";
import {
  CUBETAS_AGING, CUBETA_LABELS_LARGAS, CUBETA_TONO_KPI, type CubetaAging,
} from "@/lib/aging/buckets";
import { AgingKpiBucket } from "@/components/shared/kpi/AgingKpiBucket";
import { CxcAgingMobileCard } from "@/features/cxc/components/CxcAgingMobileCard";
import { TABLE_DENSITY } from "@/components/shared/dataTable/tableTokens";
import { Link } from "react-router";
import { CXC_AGING_ALCANCE, CXC_AGING_DESCRIPCION, CXC_AGING_FECHA_LABEL } from "../domain/agingScope";
import { cubetaDesdeFiltro } from "@/lib/aging/reportScope";

interface Filters extends Record<string, string> { cubeta: string }
const DEFAULTS: Filters = { cubeta: "todas" };
export default function CxcAging() {
  useDocumentTitle("Antigüedad de cobranza");
  const [fecha, setFecha] = useState<string>(() => todayLocalISO());
  const aging = useCxcAging(fecha);
  const {
    rowsFiltradas, isLoading, isFetching, totales, isError, refetch, monedas, monedaActiva, setMoneda,
  } = aging;
  const columns = useMemo(() => buildCxcAgingColumns(monedaActiva), [monedaActiva]);
  const [drilldown, setDrilldown] = useState<{ cli: CxcAgingRow; cubeta: CubetaAging | "todas" } | null>(null);

  const paged = useClientPagedList<CxcAgingRow, Filters>({
    data: rowsFiltradas,
    isLoading,
    defaultFilters: DEFAULTS,
    filterLabels: { cubeta: "Con saldo en" },
    defaultSort: { key: "saldo", dir: "desc" },
    searchAccessor: (r) => r.cliente_nombre,
    filterPredicate: (r, ff) => {
      switch (ff.cubeta) {
        case "vigente": return r.vigente > 0;
        case "1_30":    return r.d_1_30 > 0;
        case "31_60":   return r.d_31_60 > 0;
        case "61_90":   return r.d_61_90 > 0;
        case "mas_90":  return r.mas_90 > 0;
        default: return true;
      }
    },
    sorters: {
      cliente: (a, b) => a.cliente_nombre.localeCompare(b.cliente_nombre),
      facturas: (a, b) => a.num_facturas - b.num_facturas,
      vigente: (a, b) => a.vigente - b.vigente,
      d_1_30: (a, b) => a.d_1_30 - b.d_1_30,
      d_31_60: (a, b) => a.d_31_60 - b.d_31_60,
      d_61_90: (a, b) => a.d_61_90 - b.d_61_90,
      mas_90: (a, b) => a.mas_90 - b.mas_90,
      saldo: (a, b) => a.saldo_total - b.saldo_total,
    },
  });

  const exportacionBloqueada = paged.filteredCount === 0 || isLoading || isFetching || isError;
  return (
    <PageContainer width="wide">
      <PageHeader
        icon={<LayoutList className="h-6 w-6 text-accent" />}
        title="Antigüedad de saldos"
        description={`Saldos actuales por cliente agrupados por días de vencimiento (${monedaActiva}).`}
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
              onClick={() => exportarCxcAgingCsv(paged.filteredRows, monedaActiva, fecha, { search: paged.search, cubeta: paged.filters.cubeta })}
              disabled={exportacionBloqueada}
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
        idFecha="aging-cxc-corte"
        fechaLabel={CXC_AGING_FECHA_LABEL}
      />
      <p className="text-body-sm text-muted-foreground">
        <strong>{CXC_AGING_ALCANCE}.</strong> {CXC_AGING_DESCRIPCION}
      </p>

      {isFetching && !isLoading && (
        <p role="status" className="text-body-sm text-muted-foreground">Actualizando saldos… El CSV estará disponible al terminar la consulta.</p>
      )}
      <CargaGuard
        isLoading={isLoading}
        isError={isError}
        onRetry={refetch}
        errorTitle="No se pudo cargar la antigüedad de saldos"
        errorDescription="Ocurrió un error al obtener los saldos de clientes. Intenta de nuevo."
      >
      <p className="text-body-sm text-muted-foreground">Totales de {monedaActiva}, antes de filtros de clientes.</p>
      <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
        {CUBETAS_AGING.map((b) => (
          <AgingKpiBucket
            key={b}
            label={CUBETA_LABELS_LARGAS[b]}
            value={totales[b]}
            moneda={monedaActiva}
            tone={totales[b] > 0 ? CUBETA_TONO_KPI[b] : "default"}
          />
        ))}
      </div>

      <UnifiedFiltersBar
        search={paged.search}
        onSearchChange={paged.setSearch}
        searchPlaceholder="Buscar cliente…"
        primary={
          <Select value={paged.filters.cubeta} onValueChange={(v) => paged.setFilter("cubeta", v)}>
            <SelectTrigger className="w-[180px]" aria-label="Cubeta">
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

      <p className="text-body-sm text-muted-foreground">
        CSV: {paged.filteredCount} clientes con los filtros actuales, en todas las páginas. Cada fila incluye el saldo de todas sus cubetas.
      </p>
      <Card>
        <CardContent className="p-0">
          <ResponsiveDataTable<CxcAgingRow>
            columns={columns}
            data={paged.rows}
            isLoading={paged.isLoading}
            rowKey={(r) => `${r.cliente_id}-${r.moneda}`}
            sortMode="server"
            controlledSort={paged.controlledSort}
            onSortChange={paged.setSort}
            pagination={paged.pagination}
            onRowClick={(r) => setDrilldown({ cli: r, cubeta: cubetaDesdeFiltro(paged.filters.cubeta) })}
            getRowAriaLabel={(r) => `Ver facturas con saldo de ${r.cliente_nombre}`}
            emptyState={<FilteredListEmptyState
              filtered={paged.activeCount > 0} onClearFilters={paged.resetAll}
              message={`Sin saldos pendientes por cobrar en ${monedaActiva}.`}
              hint="No hay facturas con saldo abierto en esta moneda."
              filteredHint={`Prueba otra búsqueda o limpia los filtros para ver los saldos en ${monedaActiva}. Se conserva la fecha para antigüedad.`}
            />}
            striped
            hoverable
            density={TABLE_DENSITY.embebida}
            mobileCard={(r) => <CxcAgingMobileCard row={r} />}
          />
        </CardContent>
      </Card>
      </CargaGuard>

      <CxcAgingDrillDownDialog
        open={!!drilldown}
        onOpenChange={(o) => !o && setDrilldown(null)}
        cliente={drilldown?.cli ?? null}
        cubetaInicial={drilldown?.cubeta ?? "todas"}
        fechaReferencia={fecha}
      />
    </PageContainer>
  );
}
