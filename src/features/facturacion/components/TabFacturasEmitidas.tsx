import { useId, useMemo, useState } from "react";
import { AlertCircle, Receipt } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { hoyMx } from "@/lib/date/mx";
import { FILTRO_ANCHO } from "@/lib/ui/filterWidths";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ResponsiveDataTable } from "@/components/shared/dataTable/ResponsiveDataTable";
import { useRowSelection } from "@/components/shared/dataTable/useRowSelection";
import { buildSelectionColumn } from "@/components/shared/dataTable/buildSelectionColumn";
import { UnifiedFiltersBar } from "@/components/shared/filters/UnifiedFiltersBar";
import { FacturasMasivasToolbar } from "@/features/facturacion/components/FacturasMasivasToolbar";
import { FacturasEmitidasFooter } from "@/features/facturacion/components/FacturasEmitidasFooter";
import { FacturaEmitidaMobileCard } from "@/features/facturacion/components/FacturaEmitidaMobileCard";
import EmptyState from "@/components/empty/EmptyState";
import { usePermissions } from "@/hooks/shared";
import type { Factura } from "@/features/facturacion/routes/facturacionColumns";
import { buildFacturasEmitidasChips } from "./facturasEmitidasChips";
import { FacturasExportMenu } from "./FacturasExportMenu";
import type { Database } from "@/types/db";
import { RangoFechaEmision } from "./RangoFechaEmision";
import { TABLE_DENSITY } from "@/components/shared/dataTable/tableTokens";
import type { FacturasEmitidasProps } from "./facturasEmitidasProps";

type EstadoFactura = Database["public"]["Enums"]["estado_factura"];
const ESTADOS_FACTURA: EstadoFactura[] = [
  "Borrador", "Por timbrar", "Emitida", "Parcialmente pagada", "Pagada", "Vencida", "Cancelada",
];

function buildEmptyAction(hayFiltros: boolean, canEmitir: boolean, onClear: () => void, onCreate?: () => void) {
  if (hayFiltros) return { label: "Limpiar filtros", onClick: onClear };
  return canEmitir && onCreate ? { label: "Nueva factura", onClick: onCreate } : undefined;
}

function emptyCopy(hayFiltros: boolean) {
  return hayFiltros
    ? { title: "No se encontraron facturas", description: "Ajusta los filtros o busca con otro término." }
    : { title: "Aún no hay facturas", description: "Las facturas creadas desde embarques o proformas aparecerán aquí." };
}

export function TabFacturasEmitidas({ filtros: f, tabla: t, acciones: a }: FacturasEmitidasProps) {
  const { canEmitirFactura } = usePermissions();
  const consultaPendiente = t.isLoading || t.isError;
  const selection = useRowSelection();
  const idsVisibles = useMemo(() => new Set(t.data.map(({ id }) => id)), [t.data]);
  const dateId = useId();
  const hoy = hoyMx();
  const [fechaInvalida, setFechaInvalida] = useState({ desde: false, hasta: false });
  const columnsConSeleccion = useMemo(() => [buildSelectionColumn<Factura>(), ...t.columns], [t.columns]);

  const chips = useMemo(() => buildFacturasEmitidasChips(f), [f]);
  const hayFiltros = Boolean(f.search || chips.length);
  const primarySlot = (
    <>
      <Select value={f.filterEstado} onValueChange={(v) => f.setFilter("estado", v)}>
        <SelectTrigger className={FILTRO_ANCHO.mdAuto} aria-label="Estado de la factura">
          <SelectValue placeholder="Estado" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="todos">Todos los estados</SelectItem>
          {ESTADOS_FACTURA.map((e) => <SelectItem key={e} value={e}>{e}</SelectItem>)}
        </SelectContent>
      </Select>
      <Select value={f.filterCliente} onValueChange={(v) => f.setFilter("cliente", v)} disabled={f.loadingClientes || f.errorClientes}>
        <SelectTrigger className={FILTRO_ANCHO.lgAuto} aria-label="Cliente"><SelectValue placeholder={f.loadingClientes ? "Cargando clientes…" : "Cliente"} /></SelectTrigger>
        <SelectContent>
          <SelectItem value="todos">Todos los clientes</SelectItem>
          {f.clientes.map((c) => <SelectItem key={c.id} value={c.id}>{c.nombre}</SelectItem>)}
        </SelectContent>
      </Select>
      {f.errorClientes && <div role="alert" className="text-body-sm text-destructive">
        No se pudieron cargar los clientes. <Button variant="link" size="sm" onClick={f.onRetryClientes}>Reintentar</Button>
      </div>}
    </>
  );
  const emptyAction = buildEmptyAction(hayFiltros, canEmitirFactura, f.onClear, a.onCreateNew);
  const emptyText = emptyCopy(hayFiltros);
  const exportRangoBloqueado = f.rangoInvertido || fechaInvalida.desde || fechaInvalida.hasta;
  const setInvalida = (etiqueta: "desde" | "hasta") => (inv: boolean) =>
    setFechaInvalida((prev) => (prev[etiqueta] === inv ? prev : { ...prev, [etiqueta]: inv }));
  const secondarySlot = (
    <div className="space-y-4">
      <RangoFechaEmision
        id={`${dateId}-desde`} etiqueta="desde" value={f.fechaDesde}
        max={f.fechaHasta || hoy} onChange={f.setFechaDesde} onInvalidChange={setInvalida("desde")}
      />
      <RangoFechaEmision
        id={`${dateId}-hasta`} etiqueta="hasta" value={f.fechaHasta}
        min={f.fechaDesde || undefined} max={hoy} onChange={f.setFechaHasta} onInvalidChange={setInvalida("hasta")}
      />
    </div>
  );

  return (
    <>
      <Card>
        <CardContent className="p-4 space-y-3">
          <p className="text-body-sm text-muted-foreground">
            Historial de facturas de todos los estados, incluidos borradores y por timbrar.
          </p>
          <div className="flex flex-wrap gap-3 items-start">
            <div className="flex-1 min-w-[240px]">
              <UnifiedFiltersBar
                search={f.search}
                onSearchChange={f.setSearch}
                searchPlaceholder="Buscar factura o cliente…"
                primary={primarySlot}
                secondary={secondarySlot}
                chips={chips}
                activeCount={chips.length}
                onClearAll={f.onClear}
              />
            </div>
            <FacturasExportMenu acciones={a} rangoInvertido={exportRangoBloqueado} />
          </div>
          {f.rangoInvertido ? (
            <Alert variant="destructive">
              <AlertCircle className="size-4" aria-hidden />
              <AlertDescription className="flex flex-wrap items-center gap-2">
                <span>La fecha final de emisión es anterior a la inicial.</span>
                <Button variant="link" size="sm" className="h-auto p-0" onClick={f.limpiarRango}>Quitar rango de emisión</Button>
              </AlertDescription>
            </Alert>
          ) : consultaPendiente ? (
            <p role="status" className="text-body-sm text-muted-foreground">
              {t.isError ? "Los conteos no están disponibles." : "Consultando facturas…"}
            </p>
          ) : (
            <div className="text-body-sm text-muted-foreground">
              <strong className="text-foreground">{t.facturasFiltradas.length}</strong> filas visibles
              {" · "}{t.totalFacturas} facturas con los filtros actuales
            </div>
          )}
        </CardContent>
      </Card>

      {!f.rangoInvertido && (
        <>
          <FacturasMasivasToolbar
            selectedIds={selection.selectedIds}
            visibleIds={idsVisibles}
            revisandoFilas={consultaPendiente}
            onClear={selection.clear}
            onMarked={selection.remove}
          />

          <Card>
            <CardContent className="p-0">
              <ResponsiveDataTable
                columns={columnsConSeleccion}
                data={t.data}
                isLoading={t.isLoading}
                isError={t.isError}
                onRetry={t.onRetry}
                emptyMessage="No se encontraron facturas"
                emptyState={
                  <EmptyState
                    icon={Receipt}
                    title={emptyText.title}
                    description={emptyText.description}
                    primaryAction={emptyAction}
                  />
                }
                rowKey={(f) => f.id}
                density={TABLE_DENSITY.listado}
                getRowHref={(f) => `/facturacion/${f.id}`}
                rowSelection={selection.rowSelection}
                onRowSelectionChange={selection.onRowSelectionChange}
                pagination={{
                  page: t.page,
                  totalPages: t.totalPages,
                  onPageChange: t.setPage,
                  pageSize: t.pageSize,
                  onPageSizeChange: (s) => { t.setPageSize(s); t.setPage(0); },
                  pageSizeOptions: [50, 100, 200, 500],
                  pageSizeLabels: { 500: "500" }, total: t.totalFacturas,
                }}
                mobileCard={(factura) => (
                  <FacturaEmitidaMobileCard
                    factura={factura}
                    seleccionada={selection.isSelected(factura.id)}
                    onSeleccionar={() => selection.toggle(factura.id)}
                  />
                )}
              />
            </CardContent>
          </Card>

          {!consultaPendiente && <FacturasEmitidasFooter facturas={t.facturasFiltradas} />}
        </>
      )}

    </>
  );
}
