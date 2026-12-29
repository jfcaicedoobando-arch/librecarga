/**
 * Cockpit de Facturación (Fase 2 — bandejas de trabajo estilo ERP).
 *
 * En vez de 2 tabs planos, el módulo se organiza en 7 bandejas por acción
 * pendiente (Embarques sin factura, Proformas listas, Por timbrar, Por
 * cobrar, Vencidas, REP pendientes, Emitidas, Notas de crédito). Cada
 * bandeja tiene su conteo en un badge y una acción rápida por fila.
 *
 * v13.823.232: se retiró la bandeja "Por enviar" (no todas las facturas
 * se envían por correo; muchos clientes descargan del portal). El envío
 * por correo sigue disponible desde el detalle de cada factura.
 *
 * La bandeja activa se sincroniza con la URL (`?bandeja=por-timbrar`)
 * para permitir enlaces profundos y refresh sin perder contexto.
 *
 * URLs viejas (?tab=cobranza|liquidacion|proyeccion|pendientes) → redirect.
 */
import { useCallback, useMemo, useState } from "react";
import { Navigate, useSearchParams } from "react-router";
import { ChartColumn, FilePlus2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { PageContainer } from "@/components/shared/PageContainer";
import { PageHeader } from "@/components/shared/PageHeader";
import { DashboardEjecutivoFacturacion } from "@/features/facturacion/components/DashboardEjecutivoFacturacion";
import { PeriodoFiscalSelector } from "@/features/facturacion/components/PeriodoFiscalSelector";
import { FacturacionDialogs } from "@/features/facturacion/components/FacturacionDialogs";
import { FacturacionBandejasTabs } from "@/features/facturacion/components/bandejas/FacturacionBandejasTabs";
import type { BandejaId } from "@/features/facturacion/components/bandejas/BandejaTabs";
import { useFacturacionPageController, useFacturacionDateRange } from "@/features/facturacion/hooks";
import { usePermissions, useDocumentTitle } from "@/hooks/shared";
import { useIsMobile } from "@/hooks/shared/useIsMobile";
import { buildFacturaColumns } from "./facturacionColumns";

const LEGACY_TAB_REDIRECTS: Record<string, string> = {
  cobranza: "/cobranza",
  liquidacion: "/compras/por-pagar",
  proyeccion: "/reportes/cierre-mensual",
  pendientes: "/proformas?estado=aceptada",
};

// Alias hacia atrás: `?bandeja=por-facturar` sigue funcionando y apunta al
// nuevo id `embarques-sin-factura` (mismo contenido, nombre más claro).
const BANDEJA_ALIASES: Record<string, BandejaId> = {
  "por-facturar": "embarques-sin-factura",
};

const BANDEJAS_VALIDAS: BandejaId[] = [
  "embarques-sin-factura", "proformas-listas",
  "por-timbrar",
  "por-cobrar", "vencidas", "rep-pendientes",
  "emitidas", "notas", "reps",
];

export default function Facturacion() {
  useDocumentTitle("Facturación");
  const [searchParams, setSearchParams] = useSearchParams();
  const legacyTab = searchParams.get("tab");
  const redirectTo = legacyTab ? LEGACY_TAB_REDIRECTS[legacyTab] : undefined;

  const { canEmitirFactura } = usePermissions();
  const [openFacturaManual, setOpenFacturaManual] = useState(false);
  const [mostrarResumen, setMostrarResumen] = useState(false);
  const movil = useIsMobile();

  const { setRango, limpiar: limpiarRango, desdeIso, hastaIso } = useFacturacionDateRange();

  const bandejaUrlRaw = searchParams.get("bandeja");
  const bandejaAliased = bandejaUrlRaw && BANDEJA_ALIASES[bandejaUrlRaw]
    ? BANDEJA_ALIASES[bandejaUrlRaw]
    : (bandejaUrlRaw as BandejaId | null);
  const activeBandeja: BandejaId =
    bandejaAliased && BANDEJAS_VALIDAS.includes(bandejaAliased) ? bandejaAliased : "por-timbrar";

  const setActiveBandeja = useCallback((next: string) => {
    const params = new URLSearchParams(searchParams);
    params.set("bandeja", next);
    params.delete("page");
    setSearchParams(params, { replace: true });
  }, [searchParams, setSearchParams]);

  const parseIso = (iso: string): Date | null => {
    if (!iso) return null;
    const d = new Date(`${iso}T00:00:00`);
    return Number.isNaN(d.getTime()) ? null : d;
  };
  // El rango cambia la consulta completa; el hook reinicia la página en la misma URL.
  const setFechaDesde = (v: string) => { setRango({ desde: v ? parseIso(v) : null }); };
  const setFechaHasta = (v: string) => { setRango({ hasta: v ? parseIso(v) : null }); };

  const {
    search, setSearch,
    filterEstado, filterCliente, setFilter,
    page, setPage, pageSize, setPageSize,
    paginatedFacturas, facturasFiltradas, totalPages, totalCount, rangoInvertido,
    loadingFacturas,
    errorFacturas,
    refetchFacturas,
    clientesDisponibles, loadingClientes, errorClientes, refetchClientes,
    exportarFacturasCsv, exportarLayoutContable, exportando, exportacionDeshabilitada,
  } = useFacturacionPageController({ fechaDesde: desdeIso, fechaHasta: hastaIso, activeTab: activeBandeja });

  const clearFiltros = () => {
    const params = new URLSearchParams(searchParams);
    for (const key of ["q", "estado", "cliente", "desde", "hasta", "page"]) params.delete(key);
    setSearchParams(params, { replace: true });
  };

  const facturaColumns = useMemo(() => buildFacturaColumns(), []);

  if (redirectTo) return <Navigate to={redirectTo} replace />;

  const periodo = activeBandeja === "emitidas" && (
    <PeriodoFiscalSelector desdeIso={desdeIso} hastaIso={hastaIso} onChange={setRango} />
  );
  return (
    <PageContainer width="wide" finance>
      <TooltipProvider delayDuration={150}>
        <PageHeader
          title="Facturación"
          actions={
            <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
              <Button variant="ghost" aria-label="Resumen" aria-expanded={mostrarResumen} aria-controls="resumen-facturacion"
                className="max-sm:size-11 max-sm:p-0"
                onClick={() => setMostrarResumen(prev => !prev)}>
                <ChartColumn aria-hidden className="size-4" /> <span className="hidden sm:inline">Resumen</span>
              </Button>
              {!movil && periodo}
              {canEmitirFactura && (
                <Button aria-label="Nueva factura manual" className="max-sm:size-11 max-sm:p-0" onClick={() => setOpenFacturaManual(true)}>
                  <FilePlus2 aria-hidden className="size-4" /> <span className="hidden sm:inline">Nueva factura manual</span>
                </Button>
              )}
            </div>
          }
        />

        <div id="resumen-facturacion" hidden={!mostrarResumen}>
          {mostrarResumen && <DashboardEjecutivoFacturacion onSelect={(bandeja) => {
            setActiveBandeja(bandeja);
            setMostrarResumen(false);
          }} />}
        </div>

        {/* v13.425.1 — el guard global se quitó: sólo la bandeja "Emitidas"
            depende de esta query y ya pinta su propio error/reintento.
            Antes, 20 s de carga lenta desmontaban las 8 bandejas. */}
        <FacturacionBandejasTabs
            activeBandeja={activeBandeja}
            setActiveBandeja={setActiveBandeja}
            emitidas={{
              filtros: {
                search, setSearch,
                periodo: movil ? periodo : null,
                filterEstado, filterCliente, setFilter,
                fechaDesde: desdeIso ?? "", setFechaDesde,
                fechaHasta: hastaIso ?? "", setFechaHasta,
                rangoInvertido, limpiarRango,
                clientes: clientesDisponibles,
                loadingClientes, errorClientes, onRetryClientes: refetchClientes,
                onClear: clearFiltros,
              },
              tabla: {
                columns: facturaColumns,
                data: paginatedFacturas,
                facturasFiltradas,
                totalFacturas: totalCount,
                isLoading: loadingFacturas,
                isError: errorFacturas,
                onRetry: refetchFacturas,
                page, totalPages, setPage,
                pageSize, setPageSize,
              },
              acciones: {
                exportarFacturasCsv,
                exportarLayoutContable,
                exportando,
                exportacionDeshabilitada,
                onCreateNew: () => setOpenFacturaManual(true),
              },
            }}
        />


        <FacturacionDialogs
          openFacturaManual={openFacturaManual}
          setOpenFacturaManual={setOpenFacturaManual}
        />
      </TooltipProvider>
    </PageContainer>
  );
}
