/**
 * Tabs Kanban/Tabla de /crm/oportunidades. Extraído de `Oportunidades` para
 * mantenerlo compacto.
 */
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ResponsiveDataTable } from "@/components/shared/dataTable/ResponsiveDataTable";
import { LoadingState } from "@/components/shared/states/LoadingState";
import { ErrorState } from "@/components/shared/states/ErrorState";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { TABLE_DENSITY } from "@/components/shared/dataTable/tableTokens";
import { useLocalPagination } from "@/hooks/shared";
import OportunidadKanban from "@/features/crm/components/OportunidadKanban";
import type { ColumnDef } from "@/components/shared/dataTable/tanstackTypes";
import type { CrmEtapaRow, CrmOportunidadRow } from "@/features/crm/hooks";
import { OportunidadMobileCard } from "@/features/crm/components/OportunidadMobileCard";

interface Props {
  vista: string;
  onVistaChange: (v: "kanban" | "tabla") => void;
  isError: boolean;
  isLoading: boolean;
  refetch: () => void;
  etapas: CrmEtapaRow[];
  ops: CrmOportunidadRow[];
  onMover: (id: string, etapaId: string, probDefault: number) => void;
  puedeMover: (o: CrmOportunidadRow) => boolean;
  onClickCard: (id: string) => void;
  onNuevo?: (etapaId: string) => void;
  columnas: ColumnDef<CrmOportunidadRow, unknown>[];
  onLimpiarFiltros?: () => void;
}

export default function OportunidadesTabsView({
  vista, onVistaChange, isError, isLoading, refetch,
  etapas, ops, onMover, puedeMover, onClickCard, onNuevo, columnas, onLimpiarFiltros,
}: Props) {
  const { pageRows, pagination } = useLocalPagination(ops, 25);
  return (
    <Tabs value={vista} onValueChange={(v) => onVistaChange(v === "tabla" ? "tabla" : "kanban")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <TabsList variant="vista" aria-label="Vista de oportunidades">
          <TabsTrigger variant="vista" value="kanban">Kanban</TabsTrigger>
          <TabsTrigger variant="vista" value="tabla">Tabla</TabsTrigger>
        </TabsList>
        {!isLoading && !isError && (
          <Badge variant="neutral" size="sm" className="tabular-nums">
            {ops.length} oportunidad{ops.length === 1 ? "" : "es"}
          </Badge>
        )}
      </div>
      <TabsContent value="kanban" className="mt-2">
        {isError ? (
          <ErrorState onRetry={() => void refetch()} />
        ) : isLoading ? (
          <LoadingState label="Cargando oportunidades…" />
        ) : ops.length === 0 && onLimpiarFiltros ? (
          <Card>
            <CardContent className="p-4">
              <EmptyStateInline
                message="No hay oportunidades con estos filtros."
                action={{ label: "Limpiar filtros", onClick: onLimpiarFiltros }}
              />
            </CardContent>
          </Card>
        ) : (
          <OportunidadKanban
            etapas={etapas}
            oportunidades={ops}
            onMover={onMover}
            puedeMover={puedeMover}
            onClickCard={onClickCard}
            onNuevo={onNuevo}
          />
        )}
      </TabsContent>
      <TabsContent value="tabla" className="mt-4">
        <Card>
          <CardContent className="p-0">
            {isError ? (
              <ErrorState className="m-4" onRetry={() => void refetch()} />
            ) : (
              <ResponsiveDataTable
                columns={columnas}
                data={pageRows}
                isLoading={isLoading}
                pagination={pagination}
                emptyMessage="No hay oportunidades"
                emptyState={onLimpiarFiltros && (
                  <EmptyStateInline
                    message="No hay oportunidades con estos filtros."
                    action={{ label: "Limpiar filtros", onClick: onLimpiarFiltros }}
                  />
                )}
                getRowHref={(o) => `/crm/oportunidades/${o.id}`}
                rowKey={(o) => o.id}
                density={TABLE_DENSITY.listado}
                mobileCard={(o) => <OportunidadMobileCard oportunidad={o} etapas={etapas} />}
              />
            )}
          </CardContent>
        </Card>
      </TabsContent>
    </Tabs>
  );
}
