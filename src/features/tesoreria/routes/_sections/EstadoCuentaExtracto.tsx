import { useMemo, useState } from "react";
import { AsyncBoundary } from "@/components/shared/states/AsyncBoundary";
import { KpiGridSkeleton } from "@/components/shared/skeletons";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { TABLE_DENSITY } from "@/components/shared/dataTable/tableTokens";
import { ResponsiveDataTable } from "@/components/shared/dataTable/ResponsiveDataTable";
import { MoneyCell } from "@/components/shared/MoneyCell";
import { formatCurrency, formatDate } from "@/lib/formatters";
import { BotonVerPago } from "@/features/tesoreria/components/BotonVerPago";
import type { MovimientoEstadoCuenta } from "@/features/tesoreria/domain/estadoCuenta";
import type { RefPago } from "@/features/tesoreria/domain/pagoDetalle";
import type { useEstadoCuenta } from "@/features/tesoreria/hooks/useEstadoCuenta";
import { useVinculosPdfPorMovimiento, type VinculoPdfMovimiento } from "@/features/tesoreria/hooks/useVinculosPdfPorMovimiento";
import { EstadoCuentaResumen } from "./EstadoCuentaResumen";
import { EstadoCuentaMovimientosResumen } from "./EstadoCuentaMovimientosResumen";
import { EstadoVinculoMovimiento } from "../../components/EstadoVinculoMovimiento";
import { estadoCuentaColumns } from "./estadoCuentaColumns";

const PAGE_SIZE = 50;

function ExtractoMobileCard({ movimiento, moneda, vinculo, onAbrirPago }: {
  movimiento: MovimientoEstadoCuenta;
  moneda: string;
  vinculo?: VinculoPdfMovimiento;
  onAbrirPago: (pago: RefPago) => void;
}) {
  return (
    <div className="space-y-2 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-label tabular-nums text-muted-foreground">{formatDate(movimiento.fecha)}</span>
        <EstadoVinculoMovimiento movimiento={movimiento} vinculo={vinculo} />
      </div>
      <p className="break-words font-medium">{movimiento.concepto ?? "—"}</p>
      {movimiento.referencia && <p className="break-words text-body-sm text-muted-foreground">Ref. <span className="font-mono">{movimiento.referencia}</span></p>}
      <div className="grid grid-cols-2 gap-2">
        <MoneyCell label={movimiento.cargo > 0 ? "Salida" : "Entrada"} value={formatCurrency(movimiento.cargo || movimiento.abono, moneda)} />
        <MoneyCell label="Saldo" value={formatCurrency(movimiento.saldo_corrido, moneda)} highlight />
      </div>
      <BotonVerPago movimiento={movimiento} onVerPago={onAbrirPago} />
    </div>
  );
}

const claveExtracto = (resetKey: string | undefined, estado: ReturnType<typeof useEstadoCuenta>["data"]) =>
  resetKey ?? `${estado?.cuenta_id ?? ""}:${estado?.desde ?? ""}:${estado?.hasta ?? ""}`;

export function EstadoCuentaExtracto({ consulta, visibles, onAbrirPago, onLimpiarFiltros, resetKey }: {
  consulta: ReturnType<typeof useEstadoCuenta>;
  visibles: MovimientoEstadoCuenta[];
  onAbrirPago: (pago: RefPago) => void;
  onLimpiarFiltros: () => void;
  resetKey?: string;
}) {
  const { data: estado, isLoading, isError, refetch } = consulta;
  const moneda = estado?.moneda ?? "MXN";
  const clave = claveExtracto(resetKey, estado);
  const [paginaEstado, setPaginaEstado] = useState({ key: clave, page: 0 });
  const totalPages = Math.max(1, Math.ceil(visibles.length / PAGE_SIZE));
  const page = paginaEstado.key === clave ? Math.min(paginaEstado.page, totalPages - 1) : 0;
  const paginaActual = useMemo(
    () => visibles.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE),
    [visibles, page],
  );
  const { data: vinculosPdf } = useVinculosPdfPorMovimiento(paginaActual.map((movimiento) => movimiento.id));
  const columns = useMemo(() => estadoCuentaColumns(moneda, onAbrirPago, vinculosPdf), [moneda, onAbrirPago, vinculosPdf]);
  const sinCobertura = estado?.cobertura_historica === "sin_cobertura";
  const filtradoSinResultados = !!estado?.movimientos.length && visibles.length === 0 && !sinCobertura;

  return (
    <AsyncBoundary
      isLoading={isLoading}
      isError={isError}
      onRetry={() => void refetch()}
      skeleton={<KpiGridSkeleton count={4} heightClass="h-28" desktopCols={4} />}
      errorTitle="No se pudo cargar el estado de cuenta"
      errorDescription="Los saldos y movimientos no están disponibles. Reintenta para consultar la misma cuenta y periodo."
    >
      {estado ? (
        <>
          <EstadoCuentaResumen estado={estado} isLoading={false} />
          <div className="space-y-1">
            <EstadoCuentaMovimientosResumen estado={estado} visibles={visibles} moneda={moneda} />
            <ResponsiveDataTable
              columns={columns}
              data={paginaActual}
              rowKey={(m) => m.id}
              density={TABLE_DENSITY.listado}
              pagination={{
                page, totalPages, pageSize: PAGE_SIZE, total: visibles.length, hideWhenSinglePage: true,
                onPageChange: (next) => setPaginaEstado({ key: clave, page: next }),
              }}
              mobileCard={(movimiento) => (
                <ExtractoMobileCard movimiento={movimiento} moneda={moneda} vinculo={vinculosPdf?.get(movimiento.id)} onAbrirPago={onAbrirPago} />
              )}
              striped
              stickyHeader
              tableClassName="w-full"
              emptyState={filtradoSinResultados ? (
                <EmptyStateInline message="Ningún movimiento coincide con los filtros."
                  action={{ label: "Limpiar búsqueda y tipo", onClick: onLimpiarFiltros }} />
              ) : undefined}
              emptyMessage={sinCobertura ? "El periodo seleccionado es anterior al arranque de la cuenta. No hay cobertura histórica disponible." : "No hay movimientos en el periodo seleccionado."}
            />
          </div>
        </>
      ) : !isLoading && !isError && (
        <EmptyStateInline message="Selecciona una cuenta y un periodo válido para consultar el estado de cuenta." />
      )}
    </AsyncBoundary>
  );
}
