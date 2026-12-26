/**
 * Comisiones — devengadas + liquidaciones + config.
 *
 * Filtros server en la URL (nuqs), pestaña en ?tab=, con búsqueda, orden y paginación cliente.
 */
import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { PageContainer } from "@/components/shared/PageContainer";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsContent, TabsTrigger } from "@/components/ui/tabs";
import { ScrollableTabsList } from "@/components/shared/ScrollableTabsList";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { useQueryStates, parseAsString, parseAsStringLiteral } from "nuqs";
import { PageHeader } from "@/components/shared/PageHeader";
import { ResponsiveDataTable } from "@/components/shared/dataTable/ResponsiveDataTable";
import { MonthPickerMx } from "@/components/ui/month-picker-mx";
import { useComisionesDevengadas, useUsuariosVendedores } from "@/features/comisiones/hooks";
import { useVendedorasEmailWarning } from "@/features/comisiones/hooks/useVendedorasEmailWarning";
import { buildComisionesColumns, comisionSearchAccessor, comisionesSorters } from "@/features/comisiones/components/comisionesColumns";
import { ComisionMobileCard } from "@/features/comisiones/components/ComisionMobileCard";
import { TabLiquidaciones } from "@/features/comisiones/components/TabLiquidaciones";
import { AlertaComisionesPendientes } from "@/features/comisiones/components/AlertaComisionesPendientes";
import { TabVendedorasConfig } from "@/features/comisiones/components/TabVendedorasConfig";
import { ComisionesKpis } from "@/features/comisiones/components/ComisionesKpis";
import type { ComisionDevengada } from "@/features/comisiones/services";
import { UnifiedFiltersBar } from "@/components/shared/filters/UnifiedFiltersBar";
import { useClientPagedList } from "@/hooks/shared/useClientPagedList";
import { useTabsParam } from "@/hooks/shared/useTabsParam";
import { CargaGuard } from "@/components/shared/states/CargaGuard";
import { TABLE_DENSITY } from "@/components/shared/dataTable/tableTokens";
import { FILTRO_ANCHO } from "@/lib/ui/filterWidths";
import { useDocumentTitle, type ChipItem } from "@/hooks/shared";

const COMISIONES_TABS = ["devengadas", "liquidaciones", "config"] as const;
const ESTADO_VALUES = ["todos", "Devengada", "Liquidada", "Cancelada", "Por recuperar"] as const;
type EstadoUrl = typeof ESTADO_VALUES[number];

interface ClientFilters extends Record<string, string> {
  _unused: string;
}
const CLIENT_DEFAULTS: ClientFilters = { _unused: "" };

export default function Comisiones() {
  useDocumentTitle("Comisiones");
  const { activeTab: tab, setActiveTab: setTab } = useTabsParam(COMISIONES_TABS, "devengadas");
  const [server, setServer] = useQueryStates({
    v: parseAsString.withDefault("todas"),
    estado: parseAsStringLiteral(ESTADO_VALUES).withDefault("todos"),
    m: parseAsString.withDefault(""),
    origen: parseAsString.withDefault(""),
    liquidacion: parseAsString.withDefault(""),
  });

  const [periodoInvalido, setPeriodoInvalido] = useState(false);
  const setVendedora = (value: string) => setServer({ v: value === "todas" ? null : value });
  const setEstado = (value: EstadoUrl) => setServer({ estado: value === "todos" ? null : value });
  const setPeriodo = (value: string) => setServer({ m: value || null });

  const usuariosVendedores = useUsuariosVendedores();
  const vendedoras = usuariosVendedores.data ?? [];
  const { data: comisiones = [], isLoading, isError, refetch, kpis, kpisLoading, kpisError, refetchKpis } = useComisionesDevengadas({
    vendedora_id: server.v,
    estado: server.estado,
    periodo: server.m || undefined,
  });

  useVendedorasEmailWarning(vendedoras);
  const columns = useMemo(() => buildComisionesColumns(), []);

  const paged = useClientPagedList<ComisionDevengada, ClientFilters>({
    data: server.origen ? comisiones.filter((row) => row.id === server.origen) : comisiones,
    isLoading,
    defaultFilters: CLIENT_DEFAULTS,
    defaultSort: { key: "fecha", dir: "desc" },
    searchAccessor: comisionSearchAccessor,
    sorters: comisionesSorters,
  });

  const serverChips: ChipItem[] = [
    ...(server.origen ? [{ key: "origen", label: "Comisión de origen", onRemove: () => setServer({ origen: null }) }] : []),
    ...(server.v !== "todas" ? [{
      key: "v",
      label: `Vendedora: ${vendedoras.find((x) => x.id === server.v)?.nombre ?? server.v}`,
      onRemove: () => setVendedora("todas"),
    }] : []),
    ...(server.estado !== "todos" ? [{ key: "estado", label: `Estado: ${server.estado}`, onRemove: () => setEstado("todos") }] : []),
    ...(server.m ? [{ key: "m", label: `Periodo: ${server.m}`, onRemove: () => setPeriodo("") }] : []),
  ];

  return (
    <PageContainer>
      <PageHeader
        title="Comisiones"
        description="Comisiones devengadas al cobrar facturas y liquidaciones a vendedoras"
      />

      <Tabs value={tab} onValueChange={setTab} className="space-y-4">
        <ScrollableTabsList activeValue={tab} aria-label="Secciones de comisiones">
          <TabsTrigger value="devengadas" className="gap-1.5">
            Devengadas
            <Badge variant="neutral" size="sm">{comisiones.length}</Badge>
          </TabsTrigger>
          <TabsTrigger value="liquidaciones">Liquidaciones</TabsTrigger>
          <TabsTrigger value="config">Configuración</TabsTrigger>
        </ScrollableTabsList>

        <TabsContent value="devengadas" className="space-y-4">
          <AlertaComisionesPendientes />
          <ComisionesKpis kpis={kpis} loading={kpisLoading} error={kpisError} onRetry={() => { void refetchKpis(); }} />

          <UnifiedFiltersBar
            search={paged.search}
            onSearchChange={paged.setSearch}
            searchPlaceholder="Buscar factura, cliente o expediente…"
            primary={
              <>
                <Select value={server.v} onValueChange={setVendedora}>
                  <SelectTrigger className={FILTRO_ANCHO.mdAuto} aria-label="Vendedora"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="todas">Todas las vendedoras</SelectItem>
                    {vendedoras.map((v) => <SelectItem key={v.id} value={v.id}>{v.nombre}</SelectItem>)}
                  </SelectContent>
                </Select>
                <Select value={server.estado} onValueChange={(v) => setEstado(v as EstadoUrl)}>
                  <SelectTrigger className={FILTRO_ANCHO.mdAuto} aria-label="Estado"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {ESTADO_VALUES.map((e) => (
                      <SelectItem key={e} value={e}>{e === "todos" ? "Todos los estados" : e}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <div className="w-52 max-w-full md:w-45">
                  <Label htmlFor="comisiones-periodo" className="sr-only">Periodo</Label>
                  <MonthPickerMx id="comisiones-periodo" value={server.m} onChange={setPeriodo} onInvalidChange={setPeriodoInvalido} errorText={periodoInvalido ? "Usa formato MM/AAAA." : undefined} title="Periodo (MM/AAAA)" className="w-full" />
                </div>
              </>
            }
            chips={[...paged.activeChips, ...serverChips]}
            activeCount={paged.activeCount + serverChips.length}
            onClearAll={() => { paged.resetAll(); setServer({ v: null, estado: null, m: null, origen: null }); }}
          />

          <CargaGuard
            isLoading={isLoading}
            isError={isError}
            onRetry={refetch}
            errorTitle="No se pudieron cargar las comisiones"
            errorDescription="Ocurrió un error al obtener las comisiones devengadas. Intenta de nuevo."
          >
            <Card>
              <CardContent density="flush">
                <ResponsiveDataTable<ComisionDevengada>
                  columns={columns}
                  data={paged.rows}
                  isLoading={paged.isLoading}
                  emptyMessage="No hay comisiones devengadas"
                  rowKey={(c) => c.id}
                  getRowHref={(c) => `/facturacion/${c.factura_id}`}
                  getRowAriaLabel={(c) => `Abrir factura ${c.factura_numero ?? c.factura_id}`}
                  sortMode="server"
                  controlledSort={paged.controlledSort}
                  onSortChange={paged.setSort}
                  pagination={{ ...paged.pagination, hideWhenSinglePage: true }}
                  density={TABLE_DENSITY.listado}
                  mobileCard={(c) => <ComisionMobileCard row={c} />}
                />
              </CardContent>
            </Card>
          </CargaGuard>
        </TabsContent>

        <TabsContent value="liquidaciones">
          {server.liquidacion && (
            <Button variant="outline" className="mb-3" onClick={() => setServer({ liquidacion: null })}>
              Ver todas las liquidaciones
            </Button>
          )}
          <TabLiquidaciones vendedoras={vendedoras} origen={server.liquidacion} />
        </TabsContent>

        <TabsContent value="config">
          <TabVendedorasConfig vendedoras={vendedoras} estadoUsuarios={{
            cargando: usuariosVendedores.isLoading,
            error: usuariosVendedores.isError,
            consultando: usuariosVendedores.isFetching,
            reintentar: () => void usuariosVendedores.refetch(),
          }} />
        </TabsContent>
      </Tabs>
    </PageContainer>
  );
}
