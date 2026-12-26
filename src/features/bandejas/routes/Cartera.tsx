import { useMemo, useState } from "react";
import type { RowSelectionState } from "@/components/shared/dataTable/tanstackTypes";
import { Card, CardContent } from "@/components/ui/card";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { Inbox } from "lucide-react";
import { CarteraTruncadoAlert } from "./_sections/CarteraTruncadoAlert";
import { useCarteraPage } from "@/features/bandejas/hooks/useCarteraPage";
import { PageHeader } from "@/components/shared/PageHeader";
import { PageContainer } from "@/components/shared/PageContainer";
import { ResponsiveDataTable } from "@/components/shared/dataTable/ResponsiveDataTable";
import { UnifiedFiltersBar } from "@/components/shared/filters/UnifiedFiltersBar";
import { CarteraMobileCard } from "@/features/bandejas/components/CarteraMobileCard";
import { CarteraKpis } from "./_sections/CarteraKpis";
import { DatePickerMx } from "@/components/ui/date-picker-mx";
import { DialogRecordatorioCobranza, type FacturaRecordatorio } from "@/features/cobranza";
import { rangoLabel } from "@/lib/ui/rangoFechasCopy";
import { CobrosSinConfirmar, DialogCobroLoteCliente } from "@/features/facturacion";
import { derivarLoteCobro, hayEnTramiteCancelacion, motivoBloqueoCobro, puedeSeleccionarCobro } from "./_sections/carteraLote";
import { CarteraSelectionBar } from "./_sections/CarteraSelectionBar";
import { usePermissions } from "@/hooks/shared/usePermissions";
import { useDocumentTitle } from "@/hooks/shared";
import { FILTRO_ANCHO } from "@/lib/ui/filterWidths";
import { carteraEmptyState } from "./_sections/carteraEmptyState";

export default function Cartera() {
  useDocumentTitle("Cobranza");
  const [recordatorio, setRecordatorio] = useState<FacturaRecordatorio | null>(null);
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [loteOpen, setLoteOpen] = useState(false);
  const [fechasInv, setFechasInv] = useState({ from: false, to: false });
  const { canRegistrarCobro, canRegistrarCobroLote } = usePermissions();
  const {
    data,
    truncado,
    totalEnBase,
    paged,
    monedas,
    scoped,
    saldosNativos,
    vencidasCount,
    vencidoNativo,
    eqTotal,
    eqVencido,
    isError,
    refetch,
    columns,
  } = useCarteraPage((row) => setRecordatorio(row));

  const selectedIds = useMemo(() => Object.keys(rowSelection).filter((id) => rowSelection[id]), [rowSelection]);
  const seleccionadas = useMemo(
    () => data.filter((r) => selectedIds.includes(r.factura_id)),
    [data, selectedIds],
  );
  const lote = useMemo(() => derivarLoteCobro(seleccionadas), [seleccionadas]);
  const hayEnCancelacion = useMemo(() => hayEnTramiteCancelacion(seleccionadas), [seleccionadas]);
  const empty = carteraEmptyState({ search: paged.search, ...paged.filters, dateFrom: paged.dateFrom, dateTo: paged.dateTo });

  return (
    <PageContainer width="wide">
      <PageHeader
        title="Cobranza"
        description="Facturas vencidas y por vencer en los próximos 7 días. Cambia el filtro de urgencia para ver toda la cartera."
      />
      {canRegistrarCobro && <CobrosSinConfirmar permiteLote={canRegistrarCobroLote} />}
      {canRegistrarCobro && !canRegistrarCobroLote && <p className="text-body-sm text-muted-foreground">
        Abre cada factura para registrar su cobro. Tu rol permite cobros individuales.
      </p>}
      {canRegistrarCobroLote && (
        <CarteraSelectionBar
          total={selectedIds.length}
          lote={lote}
          hayEnCancelacion={hayEnCancelacion}
          bloqueoCobro={seleccionadas.map(motivoBloqueoCobro).find(Boolean)}
          onCobroLote={() => setLoteOpen(true)}
          onLimpiar={() => setRowSelection({})}
        />
      )}
      {truncado && <CarteraTruncadoAlert totalEnBase={totalEnBase} mostradas={data.length} />}
      <CarteraKpis
        totalFacturas={scoped.length}
        saldosNativos={saldosNativos}
        vencidasCount={vencidasCount}
        vencidoNativo={vencidoNativo}
        eqTotal={eqTotal}
        eqVencido={eqVencido}
        mostrarAlcance={Boolean(paged.search?.trim() || paged.dateFrom || paged.dateTo)}
      />
      <UnifiedFiltersBar
        search={paged.search}
        onSearchChange={paged.setSearch}
        searchPlaceholder="Buscar folio, cliente o expediente…"
        primary={
          <>
            <Select value={paged.filters.urgencia} onValueChange={(v) => paged.setFilter("urgencia", v)}>
              <SelectTrigger className={FILTRO_ANCHO.mdAuto} aria-label="Urgencia">
                <SelectValue placeholder="Urgencia" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="accionable">Accionable (≤7d o vencidas)</SelectItem>
                <SelectItem value="vencidas">Solo vencidas</SelectItem>
                <SelectItem value="por_vencer">Por vencer (≤7 días)</SelectItem>
                <SelectItem value="todas">Todas con saldo</SelectItem>
              </SelectContent>
            </Select>
            <Select value={paged.filters.moneda} onValueChange={(v) => paged.setFilter("moneda", v)}>
              <SelectTrigger className={FILTRO_ANCHO.smAuto} aria-label="Moneda">
                <SelectValue placeholder="Moneda" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todas">Todas las monedas</SelectItem>
                {monedas.map((m) => (
                  <SelectItem key={m} value={m}>{m}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </>
        }
        secondary={
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="cartera-from">{rangoLabel("Vencimiento", "desde")}</Label>
              <DatePickerMx id="cartera-from" value={paged.dateFrom} max={paged.dateTo || undefined} disabled={paged.isLoading}
                onInvalidChange={(inv) => setFechasInv((c) => ({ ...c, from: inv }))} onChange={(v) => { if (!fechasInv.from || !v) paged.setDateFrom(v); }} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cartera-to">{rangoLabel("Vencimiento", "hasta")}</Label>
              <DatePickerMx id="cartera-to" value={paged.dateTo} min={paged.dateFrom || undefined} disabled={paged.isLoading}
                onInvalidChange={(inv) => setFechasInv((c) => ({ ...c, to: inv }))} onChange={(v) => { if (!fechasInv.to || !v) paged.setDateTo(v); }} />
            </div>
          </div>
        }
        chips={paged.activeChips}
        activeCount={paged.activeCount}
        onClearAll={paged.resetAll}
      />

      <Card>
        <CardContent className="p-0">
          <ResponsiveDataTable
            columns={columns}
            data={paged.rows}
            rowKey={(r) => r.factura_id}
            isLoading={paged.isLoading}
            isError={isError}
            onRetry={refetch}
            getRowHref={(r) => `/facturacion/${r.factura_id}`}
            getRowAriaLabel={(r) => `Ver factura ${r.numero ?? ""}`}
            sortMode="server"
            controlledSort={paged.controlledSort}
            onSortChange={paged.setSort}
            pagination={{ ...paged.pagination, hideWhenSinglePage: true }}
            emptyIcon={Inbox}
            emptyMessage={empty.message}
            emptyHint={empty.hint}
            enableRowSelection={(row) => canRegistrarCobroLote && puedeSeleccionarCobro(row.original)}
            rowSelection={canRegistrarCobroLote ? rowSelection : undefined}
            onRowSelectionChange={canRegistrarCobroLote ? setRowSelection : undefined}
            mobileCard={(r) => (
              <CarteraMobileCard
                row={r}
                selection={canRegistrarCobroLote ? {
                  checked: !!rowSelection[r.factura_id],
                  disabled: !puedeSeleccionarCobro(r),
                  onChange: (checked) => setRowSelection((prev) => {
                    const next = { ...prev };
                    if (checked) next[r.factura_id] = true;
                    else delete next[r.factura_id];
                    return next;
                  }),
                } : undefined}
              />
            )}
          />
        </CardContent>
      </Card>

      {lote && canRegistrarCobroLote && (
        <DialogCobroLoteCliente
          open={loteOpen}
          onOpenChange={setLoteOpen}
          clienteId={lote.clienteId}
          clienteNombre={lote.clienteNombre}
          moneda={lote.moneda}
          facturas={lote.facturas}
          onDone={() => setRowSelection({})}
        />
      )}

      <DialogRecordatorioCobranza
        open={recordatorio !== null}
        onOpenChange={(open) => !open && setRecordatorio(null)}
        factura={recordatorio}
      />
    </PageContainer>
  );
}
