/**
 * /compras/notas-credito — Ola E. Listado global de notas de crédito de proveedor.
 *
 * P1-B: filtros, consulta, KPIs y exportación viven en
 * `useComprasNotasCreditoController`.
 */
import { useMemo, useState } from "react";
import { ReceiptText, Download, Banknote, Coins, Euro, ListFilter, SearchX, AlertCircle } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PageHeader } from "@/components/shared/PageHeader";
import { PageContainer } from "@/components/shared/PageContainer";
import { ResponsiveDataTable } from "@/components/shared/dataTable/ResponsiveDataTable";
import SearchInput from "@/components/shared/SearchInput";
import { KpiCard } from "@/components/shared/KpiCard";
import { formatCurrency } from "@/lib/formatters";
import { buildNotasCreditoColumns } from "./_sections/notasCreditoColumns";
import { ComprasNotaCreditoMobileCard } from "./_sections/ComprasNotaCreditoMobileCard";
import { DatePickerMx } from "@/components/ui/date-picker-mx";
import { RANGO_DESDE_LABEL, RANGO_HASTA_LABEL } from "@/lib/ui/rangoFechasCopy";
import { TABLE_DENSITY } from "@/components/shared/dataTable/tableTokens";
import { ErrorState } from "@/components/shared/states/ErrorState";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { useDocumentTitle } from "@/hooks/shared/useDocumentTitle";
import {
  useComprasNotasCreditoController,
  ESTADOS_FILTRO,
  MONEDAS_FILTRO,
  type EstadoFiltro,
  type MonedaFiltro,
} from "../hooks/useComprasNotasCreditoController";

function sinExportacion(p: {
  errorRango: string | null; fechaInvalida: boolean; empty: boolean; isError: boolean; isLoading: boolean;
}) {
  return !!p.errorRango || p.fechaInvalida || p.empty || p.isError || p.isLoading;
}

export default function ComprasNotasCredito() {
  useDocumentTitle("Notas de crédito de proveedor");
  const {
    desde, setDesde, hasta, setHasta, errorRango,
    moneda, setMoneda, estado, setEstado, search, setSearch,
    rows, isLoading, isError, refetch,
    totalMxn, totalUsd, totalEur, handleExport,
  } = useComprasNotasCreditoController();

  const [desdeInvalida, setDesdeInvalida] = useState(false);
  const [hastaInvalida, setHastaInvalida] = useState(false);
  const fechaInvalida = desdeInvalida || hastaInvalida;
  const kpiValor = (v: string) => (isError ? "No disponible" : v);
  const columns = useMemo(() => buildNotasCreditoColumns(), []);
  const filtrosActivos = moneda !== "todas" || estado !== "todos" || Boolean(search.trim());
  const limpiarFiltros = () => { setMoneda("todas"); setEstado("todos"); setSearch(""); };

  return (
    <PageContainer width="wide">
      <PageHeader
        icon={<ReceiptText className="h-6 w-6 text-accent" />}
        title="Notas de crédito de proveedor"
        description="Listado global de notas de crédito. Sólo las Aplicadas reducen el saldo a pagar."
        actions={
          <Button variant="outline" size="sm" onClick={handleExport} disabled={sinExportacion({ errorRango, fechaInvalida, empty: rows.length === 0, isError, isLoading })}>
            <Download className="size-4 mr-1.5" /> Exportar CSV
          </Button>
        }
      />

      {errorRango && (
        <Alert variant="destructive">
          <AlertCircle className="size-4" aria-hidden />
          <AlertDescription>Corrige el rango de fechas para consultar las notas de crédito.</AlertDescription>
        </Alert>
      )}

      {!errorRango && (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
          <KpiCard label="NC en el período" value={kpiValor(String(rows.length))} loading={isLoading} icon={ListFilter} />
          <KpiCard label="Aplicadas MXN" value={kpiValor(formatCurrency(totalMxn, "MXN"))} loading={isLoading} icon={Banknote} variant="success" />
          <KpiCard label="Aplicadas USD" value={kpiValor(formatCurrency(totalUsd, "USD"))} loading={isLoading} icon={Coins} variant="success" />
          <KpiCard label="Aplicadas EUR" value={kpiValor(formatCurrency(totalEur, "EUR"))} loading={isLoading} icon={Euro} variant="success" />
        </div>
      )}

      <Card>
        <CardContent className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="space-y-1">
            <Label htmlFor="nc-desde">{RANGO_DESDE_LABEL}</Label>
            <DatePickerMx id="nc-desde" value={desde} onChange={setDesde} calendarMax={hasta || undefined} onInvalidChange={setDesdeInvalida} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="nc-hasta">{RANGO_HASTA_LABEL}</Label>
            <DatePickerMx id="nc-hasta" value={hasta} onChange={setHasta} calendarMin={desde || undefined} onInvalidChange={setHastaInvalida} errorText={errorRango} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="nc-moneda">Moneda</Label>
            <Select value={moneda} onValueChange={(v) => setMoneda(v as MonedaFiltro)}>
              <SelectTrigger id="nc-moneda"><SelectValue /></SelectTrigger>
              <SelectContent>
                {MONEDAS_FILTRO.map((opcion) => (
                  <SelectItem key={opcion} value={opcion}>{opcion === "todas" ? "Todas" : opcion}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="nc-estado">Estado</Label>
            <Select value={estado} onValueChange={(v) => setEstado(v as EstadoFiltro)}>
              <SelectTrigger id="nc-estado"><SelectValue /></SelectTrigger>
              <SelectContent>
                {ESTADOS_FILTRO.map((opcion) => (
                  <SelectItem key={opcion} value={opcion}>{opcion === "todos" ? "Todos" : opcion}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1 sm:col-span-2 lg:col-span-1">
            <Label htmlFor="nc-buscar">Buscar</Label>
            <SearchInput id="nc-buscar" value={search} onChange={setSearch} placeholder="Folio NC o factura…" />
          </div>
        </CardContent>
      </Card>

      {!errorRango && <Card>
        <CardContent className="p-0">
          {isError ? (
            <ErrorState className="m-4" onRetry={() => void refetch()} />
          ) : (
          <ResponsiveDataTable
            columns={columns}
            data={rows}
            isLoading={isLoading}
            emptyState={filtrosActivos ? (
              <EmptyStateInline
                icon={SearchX}
                message="Sin notas de crédito que coincidan con la búsqueda o los filtros"
                hint="Conservamos el periodo seleccionado."
                action={{ label: "Limpiar búsqueda y filtros", onClick: limpiarFiltros }}
              />
            ) : undefined}
            emptyMessage="No hay notas de crédito en el período"
            emptyHint="Ajusta el rango de fechas o los filtros para ver resultados."
            emptyIcon={ReceiptText}
            rowKey={(r) => r.id}
            density={TABLE_DENSITY.listado}
            mobileCard={(row) => <ComprasNotaCreditoMobileCard row={row} />}
          />
          )}
        </CardContent>
      </Card>}
    </PageContainer>
  );
}
