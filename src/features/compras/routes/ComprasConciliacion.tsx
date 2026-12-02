/**
 * /compras/conciliacion — Ola D. Conciliación factura ↔ embarque.
 *
 * Muestra el estatus de cobertura de facturación de proveedor sobre los
 * conceptos_costo de cada embarque activo. Permite filtrar por estado
 * (sin_facturar / parcial / completa), moneda y buscar por expediente/cliente.
 * Un click en una fila lleva al detalle del embarque para operar los conceptos.
 *
 * P1-B: filtros, consulta y KPIs viven en `useComprasConciliacionController`.
 */
import { useMemo } from "react";
import { Link } from "react-router";
import { GitCompare, AlertTriangle, CheckCircle2, Clock } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/shared/PageHeader";
import { PageContainer } from "@/components/shared/PageContainer";
import { ResponsiveDataTable } from "@/components/shared/dataTable/ResponsiveDataTable";
import SearchInput from "@/components/shared/SearchInput";
import { KpiCard } from "@/components/shared/KpiCard";
import { formatCurrency } from "@/lib/formatters";
import { buildConciliacionColumns } from "./_sections/conciliacionColumns";
import { ComprasConciliacionMobileCard } from "./_sections/ComprasConciliacionMobileCard";
import { ConciliacionDetalleSheet } from "./_sections/ConciliacionDetalleSheet";
import { ErrorState } from "@/components/shared/states/ErrorState";
import { FilteredListEmptyState } from "@/components/empty/FilteredListEmptyState";
import { ResultadoTruncadoError } from "@/lib/supabase/assertNotTruncated";
import { ROUTES } from "@/constants/routes";
import { useDocumentTitle } from "@/hooks/shared/useDocumentTitle";
import {
  useComprasConciliacionController,
  type EstadoFiltro,
  type MonedaFiltro,
} from "../hooks/useComprasConciliacionController";

export default function ComprasConciliacion() {
  useDocumentTitle("Conciliación de compras");
  const {
    estado, setEstado, moneda, setMoneda, search, setSearch,
    detalle, setDetalle,
    rows, isLoading, isError, error, refetch, kpis,
  } = useComprasConciliacionController();

  const columns = useMemo(() => buildConciliacionColumns(), []);
  const hayFiltros = estado !== "todos" || moneda !== "todas" || Boolean(search.trim());
  const busquedaEmbarques = search.trim() ? `?q=${encodeURIComponent(search.trim())}` : "";
  const valorKpi = (valor: number | string) => isError ? "No disponible" : valor;

  const limpiarFiltros = () => {
    setEstado("todos");
    setMoneda("todas");
    setSearch("");
  };

  return (
    <PageContainer width="wide">
      <PageHeader
        icon={<GitCompare className="h-6 w-6" />}
        title="Conciliación con embarques"
        description="Presupuesto (conceptos de costo) vs facturación real de proveedor por embarque. La cobertura es un cociente total; el estado y los pendientes consideran cada concepto."
      />

      <div className="space-y-3">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <KpiCard label="Sin facturar" value={valorKpi(kpis.sinFacturar)} loading={isLoading} icon={AlertTriangle} variant="destructive" />
          <KpiCard label="Parciales" value={valorKpi(kpis.parcial)} loading={isLoading} icon={Clock} variant="warning" />
          <KpiCard label="Conciliadas" value={valorKpi(kpis.completa)} loading={isLoading} icon={CheckCircle2} variant="success" />
          <KpiCard label="Pendiente de TC" value={valorKpi(kpis.pendienteTc)} loading={isLoading} icon={AlertTriangle} variant="warning" />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <KpiCard label="Por facturar MXN (comparable)" value={valorKpi(formatCurrency(kpis.pendienteMxn, "MXN"))} loading={isLoading} />
          <KpiCard label="Por facturar USD (comparable)" value={valorKpi(formatCurrency(kpis.pendienteUsd, "USD"))} loading={isLoading} />
          <KpiCard label="Por facturar EUR (comparable)" value={valorKpi(formatCurrency(kpis.pendienteEur, "EUR"))} loading={isLoading} />
        </div>
      </div>

      <Card>
        <CardContent className="pt-4 space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <div className="space-y-1">
              <Label htmlFor="conciliacion-estado">Estado de conciliación</Label>
              <Select value={estado} onValueChange={(v) => setEstado(v as EstadoFiltro)}>
                <SelectTrigger id="conciliacion-estado"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="todos">Todos</SelectItem>
                  <SelectItem value="sin_facturar">Sin facturar</SelectItem>
                  <SelectItem value="parcial">Parcial</SelectItem>
                  <SelectItem value="completa">Conciliadas</SelectItem>
                  <SelectItem value="no_comparable">Pendiente de TC</SelectItem>
                  <SelectItem value="ajuste">Ajustes de presupuesto</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="conciliacion-moneda">Moneda</Label>
              <Select value={moneda} onValueChange={(v) => setMoneda(v as MonedaFiltro)}>
                <SelectTrigger id="conciliacion-moneda"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="todas">Todas</SelectItem>
                  <SelectItem value="MXN">MXN</SelectItem>
                  <SelectItem value="USD">USD</SelectItem>
                  <SelectItem value="EUR">EUR</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="md:col-span-2 space-y-1">
              <p className="text-body-sm font-medium">Buscar</p>
              <SearchInput
                value={search}
                onChange={setSearch}
                placeholder="Expediente o cliente…"
                aria-label="Buscar por expediente o cliente"
              />
            </div>
          </div>

          {isError ? (
            error instanceof ResultadoTruncadoError ? (
              <div className="space-y-3">
                <ErrorState
                  title="Conciliación con demasiados registros para mostrarse completa"
                  description="El informe global alcanzó su límite de lectura. Busca un expediente en Embarques y abre Costos para consultar ese expediente."
                />
                <Button asChild variant="outline" size="sm">
                  <Link to={`${ROUTES.EMBARQUES}${busquedaEmbarques}`}>Consultar embarques</Link>
                </Button>
              </div>
            ) : (
              <ErrorState onRetry={() => void refetch()} />
            )
          ) : (
          <ResponsiveDataTable
            columns={columns}
            data={rows}
            isLoading={isLoading}
            emptyState={(
              <FilteredListEmptyState
                filtered={hayFiltros}
                onClearFilters={limpiarFiltros}
                message="No hay embarques con conceptos de costo para conciliar."
              />
            )}
            rowKey={(r) => `${r.embarque_id}-${r.moneda}`}
            onRowClick={(row) => setDetalle(row)}
            stickyHeader
            mobileCard={(row) => <ComprasConciliacionMobileCard row={row} />}
          />
          )}
        </CardContent>
      </Card>

      <ConciliacionDetalleSheet embarque={detalle} onClose={() => setDetalle(null)} />
    </PageContainer>
  );
}
