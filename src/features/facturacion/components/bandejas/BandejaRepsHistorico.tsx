/**
 * Bandeja "REPs" (grupo Histórico): complementos de pago (REP) ya timbrados
 * ante el SAT. Espejo de sólo lectura de "REP pendientes": consulta con
 * buscador y descarga de PDF/XML; sin acciones de timbrado ni cancelación.
 */
import { useCallback, useMemo, useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { FileCheck2, FileDown, FileCode, SearchX } from "lucide-react";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { Button } from "@/components/ui/button";
import { ResponsiveDataTable } from "@/components/shared/dataTable/ResponsiveDataTable";
import { useOrgFilter } from "@/hooks/shared";
import { useRepsHistorico } from "@/features/facturacion/hooks/useBandejas";
import { descargarCfdiFacturapi } from "@/features/facturacion/services/descargarCfdiFacturapi";
import { useConsultarRep } from "@/features/facturacion/hooks/useConsultarRep";

import { notifyError } from "@/lib/ui/appFeedback";
import { BandejaShell } from "./BandejaShell";
import { ActualizarRepSatButton, buildRepsHistoricoColumns, estadoRepHistorico, varianteRepHistorico } from "./bandejaRepsHistoricoColumns";
import { Badge } from "@/components/ui/badge";
import { formatCurrency, formatDate, toTitleCase } from "@/lib/formatters";
import { AuthOperationChangedError, captureAuthOperationScope } from "@/lib/auth/authOperationScope";
import { mensajeDescargaCfdi } from "@/features/facturacion/domain/descargaCfdiError";
import { terminoRep } from "../../domain/busquedaRep";
import { ResultadosSustituto } from "./ResultadosSustituto";

export function BandejaRepsHistorico() {
  const { organizationId } = useOrgFilter();
  return <BandejaRepsHistoricoContenido key={organizationId} organizationId={organizationId} />;
}

function presentacionHistorico(paged: ReturnType<typeof useRepsHistorico>, org: string | null) {
  const conFiltros = paged.activeCount > 0;
  const cargando = paged.isStaleView || paged.isLoading;
  const termino = !cargando && org ? terminoRep(paged.search) : null;
  const vacio = <EmptyStateInline
    icon={conFiltros ? SearchX : FileCheck2}
    message={conFiltros ? "Ningún REP coincide con los filtros." : "Aún no hay complementos de pago (REP) timbrados."}
    action={conFiltros ? { label: "Limpiar filtros", onClick: paged.resetAll } : undefined}
  />;
  const mostrarTabla = !termino || paged.count > 0;
  const contador = cargando ? "Consultando REPs…" : !mostrarTabla
    ? "Búsqueda en el histórico y en sustituciones"
    : <><strong className="text-foreground">{paged.count}</strong> REPs timbrados</>;
  const sustituto = termino && org && <ResultadosSustituto org={org} termino={termino} vacio={mostrarTabla ? null : vacio} />;
  return { mostrarTabla, contador, sustituto, vacio };
}

function BandejaRepsHistoricoContenido({ organizationId }: { organizationId: string | null }) {
  const paged = useRepsHistorico(organizationId);
  const consultar = useConsultarRep();
  const actualizando = consultar.isPending ? consultar.variables ?? null : null;
  const { mostrarTabla, contador, sustituto, vacio } = presentacionHistorico(paged, organizationId);
  const [descargando, setDescargando] = useState<string | null>(null);


  const descargar = useCallback(async (pagoId: string, tipo: "pdf" | "xml") => {
    const scope = captureAuthOperationScope();
    setDescargando(`${pagoId}:${tipo}`);
    try {
      await descargarCfdiFacturapi({ tipo, pagoId });
    } catch (err) {
      if (!scope.isCurrent() || err instanceof AuthOperationChangedError) return;
      // UIA-13: el detalle técnico va al log/Sentry; al usuario se le dice qué hacer.
      notifyError(undefined, {
        title: tipo === "pdf" ? "No se pudo descargar el PDF" : "No se pudo descargar el XML",
        description: mensajeDescargaCfdi(err),
        error: err,
        method: "FEATURES_FACTURACION_COMPONENTS_BANDEJAREPSHISTORICO_1",
      });
    } finally {
      if (scope.isCurrent()) setDescargando(null);
    }
  }, []);

  const columns = useMemo(
    () => buildRepsHistoricoColumns({
      onDescargar: (id, tipo) => void descargar(id, tipo),
      descargando,
      onActualizarSat: (id) => consultar.mutate(id),
      actualizando,
    }),
    [descargar, descargando, consultar, actualizando],
  );


  return (
    <BandejaShell
      isError={Boolean(paged.error)}
      onRetry={() => paged.refetch()}
      search={paged.search}
      onSearchChange={paged.setSearch}
      searchPlaceholder="Buscar por folio, factura, cliente o UUID…"
      chips={paged.activeChips}
      activeCount={paged.activeCount}
      onClearAll={paged.resetAll}
      counter={contador}
    >
      {sustituto}
      {mostrarTabla && <Card>
        <CardContent className="p-0">
          <ResponsiveDataTable
            columns={columns}
            data={paged.isStaleView ? [] : paged.rows}
            isLoading={paged.isLoading || paged.isStaleView}
            emptyState={vacio}
            rowKey={(r) => r.id}
            getRowHref={(r) => `/facturacion/${r.factura_id}?tab=cobros#cobro-${r.id}`}
            getRowAriaLabel={(r) => `Abrir factura ${r.factura_numero}`}
            sortMode="server"
            controlledSort={paged.controlledSort}
            onSortChange={paged.setSort}
            pagination={paged.pagination}
            mobileCard={(r) => (
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-body truncate font-mono">{r.folio_rep}</div>
                  <div className="text-body-sm text-muted-foreground truncate mt-0.5">
                    {r.factura_numero} · {toTitleCase(r.cliente_nombre)}
                  </div>
                  <div className="text-label text-muted-foreground mt-0.5">
                    {formatDate(r.fecha_pago)} · {formatCurrency(r.monto, r.moneda)}
                  </div>
                  <Badge
                    variant={varianteRepHistorico(estadoRepHistorico(r))}
                    className="mt-1"
                  >
                    {estadoRepHistorico(r)}
                  </Badge>
                </div>
                <div data-no-row-nav onClick={(e) => e.stopPropagation()} className="flex flex-col gap-1">
                  <ActualizarRepSatButton rep={r} onActualizarSat={consultar.mutate}
                    actualizando={actualizando} className="min-h-11 min-w-11" />
                  <Button
                    size="icon" variant="outline" className="min-h-11 min-w-11"
                    loading={descargando === `${r.id}:pdf`}
                    onClick={() => void descargar(r.id, "pdf")}
                    aria-label={`Descargar PDF del REP ${r.folio_rep}`}
                  >
                    <FileDown className="size-4" />
                  </Button>
                  <Button
                    size="icon" variant="outline" className="min-h-11 min-w-11"
                    loading={descargando === `${r.id}:xml`}
                    onClick={() => void descargar(r.id, "xml")}
                    aria-label={`Descargar XML del REP ${r.folio_rep}`}
                  >
                    <FileCode className="size-4" />
                  </Button>
                </div>
              </div>
            )}
          />
        </CardContent>
      </Card>}
    </BandejaShell>
  );
}
