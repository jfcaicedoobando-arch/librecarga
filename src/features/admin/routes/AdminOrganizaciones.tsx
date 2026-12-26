import { useMemo } from "react";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Building2, Plus } from "lucide-react";
import { ResponsiveDataTable } from "@/components/shared/dataTable/ResponsiveDataTable";
import { toTitleCase } from "@/lib/formatters";
import { PageHeader } from "@/components/shared/PageHeader";
import { PageContainer } from "@/components/shared/PageContainer";
import { useAdminOrganizacionesController } from "@/features/admin/hooks";
import { AdminOrganizacionesFilters } from "@/features/admin/components/AdminOrganizacionesFilters";
import { NuevaOrganizacionDialog } from "@/features/admin/components/NuevaOrganizacionDialog";
import { buildAdminOrganizacionesColumns } from "@/features/admin/components/AdminOrganizacionesColumns";
import { useDocumentTitle } from "@/hooks/shared";
import { TABLE_DENSITY } from "@/components/shared/dataTable/tableTokens";
import { ErrorState } from "@/components/shared/states/ErrorState";

export default function AdminOrganizaciones() {
  useDocumentTitle('Organizaciones');
  const { state, setters, data, createOrg } = useAdminOrganizacionesController();
  const columns = useMemo(() => buildAdminOrganizacionesColumns(), []);
  const descripcion = data.isError
    ? "No se pudo consultar el total de organizaciones."
    : data.isLoading
      ? "Cargando organizaciones…"
      : `${data.filtered.length} de ${data.orgs.length} empresas en la plataforma.`;

  return (
    <PageContainer>
      <PageHeader
        icon={<Building2 className="h-6 w-6 text-accent" />}
        title="Organizaciones"
        description={descripcion}
        actions={
          <Button onClick={() => setters.setDialogOpen(true)}>
            <Plus className="h-4 w-4 mr-1" />
            Nueva Organización
          </Button>
        }
      />

      <AdminOrganizacionesFilters
        search={state.search}
        onSearchChange={setters.setSearch}
        planFilter={state.planFilter}
        onPlanChange={setters.setPlanFilter}
        estadoFilter={state.estadoFilter}
        onEstadoChange={setters.setEstadoFilter}
        planes={data.planes}
      />

      <div className="rounded-md border">
        {data.isError ? (
          <ErrorState className="m-4" onRetry={() => void data.refetch()} />
        ) : (
        <ResponsiveDataTable
          columns={columns}
          data={data.filtered}
          isLoading={data.isLoading}
          emptyMessage="No se encontraron organizaciones con los filtros aplicados."
          rowKey={(o) => o.id}
          density={TABLE_DENSITY.listado}
          getRowHref={(o) => `/admin/organizaciones/${o.id}`}
          mobileCard={(o) => (
            <div className="space-y-1 text-body-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium truncate">{toTitleCase(o.nombre)}</span>
                <Badge variant={o.activo ? "success" : "neutral"}>{o.activo ? "Activa" : "Inactiva"}</Badge>
              </div>
              <div className="flex items-center justify-between gap-2 text-label text-muted-foreground">
                <span className="font-mono">{o.rfc?.toUpperCase() || "—"}</span>
                <Badge variant="outline">{o.plan}</Badge>
              </div>
            </div>
          )}
        />
        )}
      </div>

      <NuevaOrganizacionDialog
        open={state.dialogOpen}
        onOpenChange={setters.setDialogOpen}
        nombre={state.nombre}
        onNombreChange={setters.setNombre}
        rfc={state.rfc}
        onRfcChange={setters.setRfc}
        ownerUserId={state.ownerUserId}
        onOwnerUserIdChange={setters.setOwnerUserId}
        onCreate={createOrg.mutate}
        isPending={createOrg.isPending}
      />
    </PageContainer>
  );
}
