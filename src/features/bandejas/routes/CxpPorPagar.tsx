/**
 * Facturas vigentes de proveedor con saldo, filtros en la URL y programación de pagos.
 */
import { useMemo, useRef, useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Inbox } from "lucide-react";
import { useCxpPorPagar } from "@/features/bandejas/hooks/useBandejas";
import { resumirCxpPorPagar } from "@/features/bandejas/domain/aggregates";
import { CxpPorPagarKpis } from "./_sections/CxpPorPagarKpis";
import { PageHeader } from "@/components/shared/PageHeader";
import { PageContainer } from "@/components/shared/PageContainer";
import { CargaGuard } from "@/components/shared/states/CargaGuard";
import { ResponsiveDataTable } from "@/components/shared/dataTable/ResponsiveDataTable";
import { useClientPagedList } from "@/hooks/shared/useClientPagedList";
import { buildCxpPorPagarColumns, type CxpRow } from "./_sections/cxpPorPagarColumns";
import { useProgramarPagoLote } from "@/features/cxp/hooks";
import { todayLocalISO } from "@/lib/date/today";
import { CxpPorPagarFiltersBar } from "@/features/bandejas/components/CxpPorPagarFiltersBar";
import { CxpPorPagarMobileCard } from "@/features/bandejas/components/CxpPorPagarMobileCard";
import { usePermissions } from "@/hooks/shared/usePermissions";
import { CxpPorPagarHeaderActions } from "./_sections/CxpPorPagarHeaderActions";
import { CxpPorPagarDialogs } from "./_sections/CxpPorPagarDialogs";
import { CxpSeleccionBanner } from "./_sections/CxpSeleccionBanner";
import type { FalloProgramacion } from "./_sections/ProgramarPagoDialog";
import {
  CXP_FILTERS_DEFAULTS,
  CXP_SORTERS,
  cxpFilterPredicate,
  cxpSearchAccessor,
  derivarLote,
  type CxpFilters,
} from "./_sections/cxpPorPagarList";

export default function CxpPorPagar() {
  const { data = [], isLoading, isError, refetch } = useCxpPorPagar();
  const { saldoMXN, porMoneda, faltaTipoCambio, vencidas } = resumirCxpPorPagar(data);
  const [rowSelection, setRowSelection] = useState({});
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [loteOpen, setLoteOpen] = useState(false);

  const [fechaProgramada, setFechaProgramada] = useState(todayLocalISO());
  const fechasPorLote = useRef(new Map<string, string>());
  const [fallosProgramacion, setFallosProgramacion] = useState<FalloProgramacion[]>([]);
  const { programar, isRunning, progreso } = useProgramarPagoLote();
  const { canPagarProveedor } = usePermissions();

  const monedas = useMemo(
    () => Array.from(new Set(data.map((r) => r.moneda).filter(Boolean))).sort(),
    [data],
  );

  const paged = useClientPagedList<CxpRow, CxpFilters>({
    data,
    isLoading,
    defaultFilters: CXP_FILTERS_DEFAULTS,
    filterLabels: { moneda: "Moneda", vencidas: "Vencidas" },
    defaultSort: { key: "dias", dir: "asc" },
    searchAccessor: cxpSearchAccessor,
    filterPredicate: cxpFilterPredicate,
    dateAccessor: (r) => r.fecha_vencimiento,
    sorters: CXP_SORTERS,
  });

  const columns = useMemo(() => buildCxpPorPagarColumns(), []);
  const selectedIds = useMemo(() => Object.keys(rowSelection), [rowSelection]);
  const claveLote = JSON.stringify([...selectedIds].sort());
  const hasSelection = selectedIds.length > 0;

  const seleccionadas = useMemo(
    () => data.filter((r) => selectedIds.includes(r.factura_id)),
    [data, selectedIds],
  );
  const lote = useMemo(() => derivarLote(seleccionadas), [seleccionadas]);

  const handleProgramar = async () => {
    if (isRunning || !hasSelection || !canPagarProveedor) return;
    const resultado = await programar(selectedIds, fechaProgramada);
    const fallos = resultado.fallos.map((fallo) => ({
      ...fallo,
      folio: seleccionadas.find((r) => r.factura_id === fallo.id)?.folio_proveedor ?? null,
    }));
    fechasPorLote.current.delete(claveLote);
    if (fallos.length > 0) {
      const claveFallidas = JSON.stringify(fallos.map(({ id }) => id).sort());
      fechasPorLote.current.set(claveFallidas, fechaProgramada);
    }
    setFallosProgramacion(fallos);
    setRowSelection(Object.fromEntries(fallos.map(({ id }) => [id, true])));
    if (fallos.length === 0) setIsDialogOpen(false);
  };

  const abrirProgramacion = () => {
    setFallosProgramacion([]);
    setFechaProgramada(fechasPorLote.current.get(claveLote) ?? todayLocalISO());
    setIsDialogOpen(true);
  };

  return (
    <PageContainer width="wide">
      <PageHeader
        title="CxP — Por pagar"
        description="Facturas de proveedor vigentes con saldo. Programa y registra los pagos."
        actions={
          <CxpPorPagarHeaderActions
            visible={canPagarProveedor && hasSelection}
            selectedCount={selectedIds.length}
            loteDisponible={!!lote}
            onProgramar={abrirProgramacion}
            onPagarLote={() => setLoteOpen(true)}
          />
        }
      />

      <CargaGuard
        isLoading={isLoading}
        isError={isError}
        onRetry={refetch}
        errorTitle="No se pudo cargar la bandeja de pagos"
        errorDescription="Revisa tu conexión y vuelve a intentar."
      >
        <CxpPorPagarKpis
          totalFacturas={data.length}
          resumen={{ saldoMXN, porMoneda, faltaTipoCambio, vencidas }}
        />

        <CxpPorPagarFiltersBar
          search={paged.search}
          onSearchChange={paged.setSearch}
          vencidas={paged.filters.vencidas}
          onVencidasChange={(v) => paged.setFilter("vencidas", v)}
          moneda={paged.filters.moneda}
          onMonedaChange={(v) => paged.setFilter("moneda", v)}
          monedas={monedas}
          dateFrom={paged.dateFrom ?? ""}
          onDateFromChange={paged.setDateFrom}
          dateTo={paged.dateTo ?? ""}
          onDateToChange={paged.setDateTo}
          chips={paged.activeChips}
          activeCount={paged.activeCount}
          onClearAll={paged.resetAll}
        />

        {canPagarProveedor && (
          <CxpSeleccionBanner
            seleccionadas={seleccionadas}
            loteDisponible={!!lote}
            onLimpiar={() => setRowSelection({})}
          />
        )}

        <Card>
          <CardContent className="p-0">
            <ResponsiveDataTable<CxpRow>
              columns={columns}
              data={paged.rows}
              rowKey={(r) => r.factura_id}
              isLoading={paged.isLoading}
              sortMode="server"
              controlledSort={paged.controlledSort}
              onSortChange={paged.setSort}
              pagination={{ ...paged.pagination, hideWhenSinglePage: true }}
              getRowHref={(r) => `/compras/facturas/${r.factura_id}`}
              getRowAriaLabel={(r) => `Factura ${r.folio_proveedor ?? ""} de ${r.proveedor_nombre ?? ""}`}
              emptyIcon={Inbox}
              emptyMessage="Sin facturas pendientes de pago"
              emptyHint="Cuando ingreses una factura de proveedor, aparecerá aquí."
              rowSelection={canPagarProveedor ? rowSelection : undefined}
              onRowSelectionChange={canPagarProveedor ? setRowSelection : undefined}
              enableRowSelection={canPagarProveedor}
              mobileCard={(r) => <CxpPorPagarMobileCard row={r} />}
            />
          </CardContent>
        </Card>

        <CxpPorPagarDialogs
          isDialogOpen={isDialogOpen}
          onDialogOpenChange={setIsDialogOpen}
          selectedCount={selectedIds.length}
          fechaProgramada={fechaProgramada}
          onFechaChange={(fecha) => {
            fechasPorLote.current.set(claveLote, fecha);
            setFechaProgramada(fecha);
          }}
          isRunning={isRunning}
          progreso={progreso}
          fallosProgramacion={fallosProgramacion}
          onConfirmarProgramar={handleProgramar}
          lote={lote}
          loteOpen={loteOpen}
          onLoteOpenChange={setLoteOpen}
          onLoteDone={() => setRowSelection({})}
        />
      </CargaGuard>
    </PageContainer>
  );
}
