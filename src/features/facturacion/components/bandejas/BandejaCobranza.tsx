import { useMemo } from "react";
import { AlarmClock, Wallet } from "lucide-react";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { FilteredListEmptyState } from "@/components/empty/FilteredListEmptyState";
import { defineColumns } from "@/components/shared/DataTable";
import { ResponsiveDataTable } from "@/components/shared/dataTable/ResponsiveDataTable";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { clientColumn, moneyColumn, dateColumn } from "@/components/shared/dataTable/columnBuilders";
import { formatCurrency, formatDate, toTitleCase } from "@/lib/formatters";
import { useClientPagedList, type ClientPagedResult } from "@/hooks/shared/useClientPagedList";
import { useCobranzaFilas } from "@/features/facturacion/hooks/useCobranza";
import { agingPorCobrarBucket, agingVencidoBucket } from "@/features/facturacion/utils/aging";
import { BandejaShell } from "./BandejaShell";
import { COL_W } from "@/components/shared/dataTable/columnWidths";
import type { FacturaCobranza } from "@/features/facturacion/services/cobranza";
import { tieneSaldoMonetario } from "@/lib/financial/toleranciaPago";

interface Filters extends Record<string, string> { moneda: string }
const DEFAULTS: Filters = { moneda: "todas" };

const MODOS = {
  porCobrar: {
    incluye: (f: FacturaCobranza) => f.estatus_cobranza !== "Vencida",
    fecha: "Vence", dias: "faltan", titulo: "Vence en", bucket: agingPorCobrarBucket,
    orden: { key: "vencimiento", dir: "asc" },
  },
  vencidas: {
    incluye: (f: FacturaCobranza) => f.estatus_cobranza === "Vencida",
    fecha: "Venció", dias: "dias", titulo: "Antigüedad", bucket: agingVencidoBucket,
    orden: { key: "dias", dir: "desc" },
  },
} as const;

type Modo = keyof typeof MODOS;

function Dias({ dias, modo, tabla }: { dias: number; modo: Modo; tabla?: boolean }) {
  const b = MODOS[modo].bucket(dias);
  const venceEn = tabla && modo === "porCobrar";
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-body-sm font-semibold tabular-nums whitespace-nowrap ${b.className}`}
      aria-label={b.ariaLabel}
      data-testid={venceEn ? "col-vence-en" : undefined}
      data-dias={venceEn ? dias : undefined}
    >
      {b.label}
    </span>
  );
}

function columnas(modo: Modo) {
  const { fecha, dias, titulo } = MODOS[modo];
  return defineColumns<FacturaCobranza>([
    {
      id: "numero",
      header: "Folio",
      accessorFn: (r) => r.numero,
      enableSorting: true,
      meta: { width: COL_W.monto, className: "font-mono whitespace-nowrap", sticky: true },
      cell: ({ row }) => row.original.numero,
    },
    clientColumn<FacturaCobranza>({ accessor: (r) => r.cliente_nombre }),
    { ...dateColumn<FacturaCobranza>({ id: "vencimiento", header: fecha, accessor: (r) => r.fecha_vencimiento }),
      meta: { width: COL_W.fecha, className: "text-body-sm whitespace-nowrap" } },
    {
      id: dias,
      header: titulo,
      accessorFn: (r) => r.dias_vencido,
      enableSorting: true,
      meta: { width: COL_W.fecha, align: "center" },
      cell: ({ row }) => <Dias dias={row.original.dias_vencido} modo={modo} tabla />,
    },
    { ...moneyColumn<FacturaCobranza>({ id: "saldo", header: "Saldo",
        accessor: (r) => r.saldo, currencyAccessor: (r) => r.moneda }),
      meta: { width: COL_W.monto, align: "right", className: "tabular-nums whitespace-nowrap font-semibold" } },
  ]);
}

function contadorVencidas(paged: ClientPagedResult<FacturaCobranza, Filters>, total: number) {
  const inicio = paged.page * paged.pageSize + 1;
  const fin = inicio + paged.rows.length - 1;
  const rango = paged.rows.length === 0 ? "0" : inicio === fin ? String(inicio) : `${inicio}–${fin}`;
  return (
    <>
      Mostrando <strong className="text-foreground">{rango}</strong> de {paged.filteredCount} {paged.filteredCount === 1 ? "factura vencida" : "facturas vencidas"}
      {paged.filteredCount !== total && <span> · {total} sin filtros</span>}
    </>
  );
}

export function BandejaCobranza({ modo }: { modo: Modo }) {
  const vencidas = modo === "vencidas";
  const { dias, fecha, orden, incluye } = MODOS[modo];
  const columns = useMemo(() => columnas(modo), [modo]);
  const { data, isLoading, isError, refetch } = useCobranzaFilas();
  const filas = useMemo(
    () => (data ?? []).filter((f) => tieneSaldoMonetario(f.saldo) && incluye(f)),
    [data, incluye],
  );
  const monedas = useMemo(
    () => Array.from(new Set(filas.map((r) => r.moneda).filter(Boolean))).sort(),
    [filas],
  );
  const paged = useClientPagedList<FacturaCobranza, Filters>({
    data: filas,
    isLoading,
    defaultFilters: DEFAULTS,
    filterLabels: { moneda: "Moneda" },
    defaultSort: orden,
    searchAccessor: (r) => `${r.numero} ${r.cliente_nombre}`,
    filterPredicate: (r, ff) => ff.moneda === "todas" || r.moneda === ff.moneda,
    sorters: {
      numero: (a, b) => a.numero.localeCompare(b.numero),
      cliente: (a, b) => a.cliente_nombre.localeCompare(b.cliente_nombre),
      vencimiento: (a, b) => a.fecha_vencimiento.localeCompare(b.fecha_vencimiento),
      [dias]: (a, b) => a.dias_vencido - b.dias_vencido,
      saldo: (a, b) => a.saldo - b.saldo,
    },
  });

  return (
    <BandejaShell
      isError={isError}
      onRetry={() => refetch()}
      search={paged.search}
      onSearchChange={paged.setSearch}
      searchPlaceholder="Buscar folio o cliente…"
      chips={paged.activeChips}
      activeCount={paged.activeCount}
      onClearAll={paged.resetAll}
      primary={
        <Select value={paged.filters.moneda} onValueChange={(v) => paged.setFilter("moneda", v)}>
          <SelectTrigger className="w-[140px]" aria-label="Moneda">
            <SelectValue placeholder="Moneda" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="todas">Todas las monedas</SelectItem>
            {monedas.map((m) => (<SelectItem key={m} value={m}>{m}</SelectItem>))}
          </SelectContent>
        </Select>
      }
      counter={vencidas
        ? isLoading || isError ? null : contadorVencidas(paged, filas.length)
        : <>Mostrando <strong className="text-foreground tabular-nums">{paged.filteredCount}</strong> de <span className="tabular-nums">{filas.length}</span> facturas por cobrar</>}
    >
      <div className="lc-ledger">
        <ResponsiveDataTable
          columns={columns}
          data={paged.rows}
          isLoading={paged.isLoading}
          emptyState={vencidas ? (
            <EmptyStateInline
              icon={AlarmClock}
              message={paged.activeCount > 0
                ? "Ninguna factura vencida coincide con los filtros."
                : "Sin cartera vencida — todas las facturas están al día."}
              action={paged.activeCount > 0 ? { label: "Limpiar filtros", onClick: paged.resetAll } : undefined}
              className="py-12"
            />
          ) : (
            <FilteredListEmptyState
              filtered={Boolean(paged.search?.trim()) || paged.activeCount > 0}
              onClearFilters={paged.resetAll}
              icon={Wallet}
              message="Sin facturas vigentes con saldo por cobrar."
            />
          )}
          rowKey={(r) => r.id}
          getRowHref={(r) => `/facturacion/${r.id}`}
          getRowAriaLabel={(r) => `Abrir factura ${r.numero}`}
          sortMode="server"
          controlledSort={paged.controlledSort}
          onSortChange={paged.setSort}
          pagination={paged.pagination}
          mobileCard={(r) => (
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="font-semibold text-body truncate font-mono">{r.numero}</div>
                <div className="text-body-sm text-muted-foreground truncate mt-0.5">{toTitleCase(r.cliente_nombre)}</div>
                <div className={vencidas ? "text-label text-muted-foreground mt-0.5" : "text-label text-muted-foreground mt-0.5 tabular-nums"}>
                  {fecha + " "}{formatDate(r.fecha_vencimiento)} · {formatCurrency(r.saldo, r.moneda)}
                </div>
              </div>
              <Dias dias={r.dias_vencido} modo={modo} />
            </div>
          )}
        />
      </div>
    </BandejaShell>
  );
}
