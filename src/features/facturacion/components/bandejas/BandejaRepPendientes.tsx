import { useCallback, useMemo, useRef, useState } from "react";
import { flexRender } from "@tanstack/react-table";
import { ReceiptText } from "lucide-react";
import { FilteredListEmptyState } from "@/components/empty/FilteredListEmptyState";
import { ResponsiveDataTable } from "@/components/shared/dataTable/ResponsiveDataTable";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useOrgFilter } from "@/hooks/shared";
import { useRowSelection } from "@/components/shared/dataTable/useRowSelection";
import { buildSelectionColumn } from "@/components/shared/dataTable/buildSelectionColumn";
import { usePagosRepPendientes, type FilaRepPendiente } from "@/features/facturacion/hooks/useBandejas";
import { useTimbrarRepsLote } from "@/features/facturacion/hooks/useTimbrarRepsLote";
import { useAmbienteEmision } from "@/features/facturacion/hooks/useAmbienteEmision";
import { BandejaShell } from "./BandejaShell";
import { BandejaRepAcciones } from "./BandejaRepAcciones";
import { RepConfirmacionDialogs } from "./RepConfirmacionDialogs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatCurrency, formatDate, toTitleCase } from "@/lib/formatters";
import { buildRepPendientesColumns, hrefCobroRep } from "./bandejaRepColumns";
import { VerificarRepEnHistorial } from "./VerificarRepEnHistorial";

const seleccionRep = buildSelectionColumn<FilaRepPendiente>();

export function BandejaRepPendientes() {
  const { organizationId } = useOrgFilter();
  return <BandejaRepPendientesContenido key={organizationId} organizationId={organizationId} />;
}

function BandejaRepPendientesContenido({ organizationId }: { organizationId: string | null }) {
  const paged = usePagosRepPendientes(organizationId);
  const { data: ambiente } = useAmbienteEmision(organizationId);
  const selection = useRowSelection();
  const { timbrar, enProceso, progreso } = useTimbrarRepsLote();
  const [pagoEnProceso, setPagoEnProceso] = useState<string | null>(null);
  const [pagoPorConfirmar, setPagoPorConfirmar] = useState<FilaRepPendiente | null>(null);
  const [lotePorConfirmar, setLotePorConfirmar] = useState<ReadonlySet<string> | null>(null);
  const timbrando = useRef(false);
  const vistaNoDisponible = paged.isLoading || paged.isFetching || paged.isStaleView || Boolean(paged.error);
  const timbradoBloqueado = vistaNoDisponible || enProceso;
  const porVerificar = useMemo(() => new Set(
    paged.rows.filter((row) => row.requiereVerificacion).map((row) => row.id),
  ), [paged.rows]);
  const seleccionTimbrable = useMemo(() => porVerificar.size > 0
    ? new Set([...selection.selectedIds].filter((id) => !porVerificar.has(id)))
    : selection.selectedIds, [porVerificar, selection.selectedIds]);
  const fueraDePagina = vistaNoDisponible ? 0 : seleccionTimbrable.size - paged.rows.filter(
    (row) => seleccionTimbrable.has(row.id),
  ).length;

  const timbrarPagos = useCallback(async (ids: readonly string[], pagoId: string | null = null) => {
    if (timbradoBloqueado || timbrando.current || ids.length === 0 || ids.some((id) => porVerificar.has(id))) return false;
    timbrando.current = true;
    setPagoEnProceso(pagoId);
    try {
      await timbrar(ids);
      return true;
    } finally {
      timbrando.current = false;
      setPagoEnProceso(null);
    }
  }, [timbrar, timbradoBloqueado, porVerificar]);

  const timbrarSeleccion = async (ids: ReadonlySet<string>) => {
    const pagos = [...ids];
    if (await timbrarPagos(pagos)) {
      selection.remove(pagos);
      setLotePorConfirmar(null);
    }
  };

  const solicitarTimbrado = () => {
    if (timbradoBloqueado || timbrando.current || seleccionTimbrable.size === 0) return;
    setLotePorConfirmar(seleccionTimbrable);
  };

  const columns = useMemo(
    () => [
      { ...seleccionRep,
        cell: (context) => context.row.getCanSelect()
          ? flexRender(seleccionRep.cell, context)
          : null },
      ...buildRepPendientesColumns({
        onTimbrar: (row) => setPagoPorConfirmar(row),
        pagoEnProceso,
        bloqueado: timbradoBloqueado,
      }),
    ],
    [pagoEnProceso, timbradoBloqueado],
  );

  return (
    <BandejaShell
      isError={Boolean(paged.error)}
      onRetry={() => paged.refetch()}
      search={paged.search}
      onSearchChange={paged.setSearch}
      searchPlaceholder="Buscar factura o cliente…"
      chips={paged.activeChips}
      activeCount={paged.activeCount}
      onClearAll={paged.resetAll}
      primary={
        <Select value={paged.filters.estado} onValueChange={(v) => paged.setFilter("estado", v)}>
          <SelectTrigger className="w-[160px]" aria-label="Estado REP">
            <SelectValue placeholder="Estado REP" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="todos">Todos los estados</SelectItem>
            <SelectItem value="Pendiente">Pendiente</SelectItem>
            <SelectItem value="Error">Error</SelectItem>
          </SelectContent>
        </Select>
      }
      counter={paged.isStaleView ? "Actualizando…" : !paged.isLoading && !paged.error && (
        <>Mostrando <strong className="text-foreground">{paged.rows.length}</strong> de {paged.count} complementos pendientes</>
      )}
    >
      <BandejaRepAcciones
        seleccionados={seleccionTimbrable.size}
        fueraDePagina={fueraDePagina}
        enProceso={enProceso}
        deshabilitado={vistaNoDisponible}
        progreso={progreso}
        onTimbrar={solicitarTimbrado}
        onLimpiar={selection.clear}
      />
      <RepConfirmacionDialogs
        ambiente={ambiente}
        pagoPorConfirmar={pagoPorConfirmar && !porVerificar.has(pagoPorConfirmar.id) ? pagoPorConfirmar : null}
        onCerrarPago={() => { if (!timbrando.current) setPagoPorConfirmar(null); }}
        onConfirmarPago={async (pago) => {
          if (await timbrarPagos([pago.id], pago.id)) setPagoPorConfirmar(null);
        }}
        lotePorConfirmar={lotePorConfirmar}
        fueraDePagina={fueraDePagina}
        enProceso={enProceso}
        confirmDisabled={vistaNoDisponible || lotePorConfirmar !== seleccionTimbrable}
        onCerrarLote={() => { if (!timbrando.current) setLotePorConfirmar(null); }}
        onConfirmarLote={async (ids) => {
          if (ids === seleccionTimbrable) await timbrarSeleccion(ids);
        }}
      />
      <div className="lc-ledger">
          <ResponsiveDataTable
            columns={columns}
            data={paged.isStaleView ? [] : paged.rows}
            isLoading={paged.isLoading || paged.isStaleView}
            emptyState={
              <FilteredListEmptyState
                filtered={Boolean(paged.search?.trim()) || paged.activeCount > 0}
                onClearFilters={paged.resetAll}
                icon={ReceiptText}
                message="Sin complementos de pago (REP) pendientes ante el SAT."
              />
            }
            rowKey={(r) => r.id}
            getRowHref={hrefCobroRep}
            getRowAriaLabel={(r) => `Abrir factura ${r.factura_numero}`}
            rowSelection={selection.rowSelection}
            onRowSelectionChange={selection.onRowSelectionChange}
            enableRowSelection={(row) => !row.original.requiereVerificacion}
            sortMode="server"
            controlledSort={paged.controlledSort}
            onSortChange={(key, dir) => { paged.setPage(0); paged.setSort(key, dir); }}
            pagination={paged.pagination}
            mobileCard={(r) => (
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-body truncate font-mono">{r.factura_numero}</div>
                  <div className="text-body-sm text-muted-foreground truncate mt-0.5">{toTitleCase(r.cliente_nombre)}</div>
                  <div className="text-label text-muted-foreground mt-0.5">
                    {formatDate(r.fecha_pago)} · {formatCurrency(r.monto, r.moneda)}
                  </div>
                  <Badge variant={!r.requiereVerificacion && r.estado_rep === "Error" ? "destructive" : "outline"} className="mt-1">
                    {r.requiereVerificacion ? "Por verificar" : r.estado_rep}
                  </Badge>
                </div>
                <div data-no-row-nav onClick={(e) => e.stopPropagation()}>
                  {r.requiereVerificacion ? <VerificarRepEnHistorial href={hrefCobroRep(r)} /> : <Button
                    size="sm"
                    variant="outline"
                    disabled={timbradoBloqueado}
                    loading={pagoEnProceso === r.id}
                    onClick={() => setPagoPorConfirmar(r)}
                    aria-label={`Timbrar REP de la factura ${r.factura_numero}`}
                  >
                    {pagoEnProceso !== r.id && <ReceiptText className="mr-2 h-3.5 w-3.5" />}
                    Timbrar
                  </Button>}
                </div>
              </div>
            )}
          />
        </div>
    </BandejaShell>
  );
}
