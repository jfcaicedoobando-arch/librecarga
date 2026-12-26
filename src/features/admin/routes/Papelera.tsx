import { useState, useMemo } from "react";
import { Trash2, RotateCcw, X } from "lucide-react";
import { PageHeader } from "@/components/shared/PageHeader";
import { PageContainer } from "@/components/shared/PageContainer";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
  SelectGroup, SelectLabel,
} from "@/components/ui/select";
import { ResponsiveDataTable } from "@/components/shared/dataTable/ResponsiveDataTable";
import PaginationControls from "@/components/shared/PaginationControls";
import DoubleConfirmDeleteDialog from "@/components/shared/DoubleConfirmDeleteDialog";
import { usePermissions, useDocumentTitle } from "@/hooks/shared";
import { Navigate } from "react-router";
import { usePapelera, type SoftTable, type TrashRow } from "@/features/admin/hooks";
import { formatFechaSegura } from "@/lib/formatters";
import { TABLAS, GRUPOS } from "./papelera/tablas";
import { buildPapeleraColumns } from "./papelera/columns";
import { TABLE_DENSITY } from "@/components/shared/dataTable/tableTokens";
import { ErrorState } from "@/components/shared/states/ErrorState";

function calcularPaginacionPapelera(args: {
  totalTabla: number | null;
  page: number;
  pageSize: number;
  rowsLength: number;
  hasNextPage: boolean;
}) {
  return {
    totalMostrado: args.totalTabla ?? args.rowsLength,
    canNext: args.totalTabla !== null ? (args.page + 1) * args.pageSize < args.totalTabla : args.hasNextPage,
  };
}

function PapeleraPaginacion({ page, canNext, totalTabla, pageSize, isLoading, onChange }: {
  page: number; canNext: boolean; totalTabla: number | null; pageSize: number; isLoading: boolean; onChange: (p: number) => void;
}) {
  if (isLoading) return null;
  const totalPages = totalTabla !== null ? Math.max(1, Math.ceil(totalTabla / pageSize)) : (canNext ? page + 2 : page + 1);
  return <PaginationControls page={page} totalPages={totalPages} total={totalTabla ?? undefined} pageSize={pageSize} onPageChange={onChange} hideWhenSinglePage />;
}

export default function Papelera() {
  useDocumentTitle('Papelera');
  const { isAdmin } = usePermissions();
  const { tabla, setTabla, page, setPage, pageSize, hasNextPage, rows, isLoading, isError, refetch, counts, restore, purge,
    countsLoading, countsError, countsFetching, refetchCounts } = usePapelera(isAdmin);
  const [purgeTarget, setPurgeTarget] = useState<TrashRow | null>(null);

  const countByTable = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of counts) map.set(c.tabla, Number(c.total ?? 0));
    return map;
  }, [counts]);

  const totalPapelera = useMemo(
    () => counts.reduce((acc, c) => acc + Number(c.total ?? 0), 0),
    [counts],
  );

  if (!isAdmin) return <Navigate to="/" replace />;

  const categoria = TABLAS.find((opcion) => opcion.value === tabla)?.label;
  const totalTabla = !countsError && countByTable.has(tabla) ? (countByTable.get(tabla) ?? 0) : null;
  const { totalMostrado, canNext } = calcularPaginacionPapelera({
    totalTabla, page, pageSize, rowsLength: rows.length, hasNextPage,
  });
  const columns = buildPapeleraColumns({
    onRestore: (id) => { if (!restore.isPending && !purge.isPending) restore.mutate(id); },
    onPurgeTarget: setPurgeTarget,
    isBusy: restore.isPending || purge.isPending,
  });

  return (
    <PageContainer>
      <PageHeader
        icon={<Trash2 className="h-6 w-6 text-accent" />}
        title="Papelera"
        description="Registros eliminados. Restaura o purga definitivamente. Al restaurar un embarque, sus contenedores, documentos, notas, eventos, facturas, seguros y conceptos se recuperan juntos."
      />

      <div className="flex items-center gap-3 flex-wrap">
        <Select value={tabla} onValueChange={(v) => setTabla(v as SoftTable)}>
          <SelectTrigger className="w-full sm:w-80" aria-label="Categoría de la papelera">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {GRUPOS.map((g) => {
              const items = TABLAS.filter((t) => t.grupo === g);
              if (items.length === 0) return null;
              return (
                <SelectGroup key={g}>
                  <SelectLabel>{g}</SelectLabel>
                  {items.map((t) => {
                    const n = countByTable.get(t.value) ?? 0;
                    return (
                      <SelectItem key={t.value} value={t.value}>
                        <span className="flex items-center justify-between gap-3 w-full">
                          <span>{t.label}</span>
                          {n > 0 && !countsError && <Badge variant="secondary" className="ml-auto">{n}</Badge>}
                        </span>
                      </SelectItem>
                    );
                  })}
                </SelectGroup>
              );
            })}
          </SelectContent>
        </Select>
        <span className="text-body-sm text-muted-foreground">
          {totalMostrado} {totalMostrado === 1 ? "registro" : "registros"} en esta tabla
        </span>
        <div className="ml-auto flex items-center gap-2 text-body-sm text-muted-foreground">
          {countsLoading ? <span role="status">Calculando total…</span> : countsError ? (
            <>
              <span role="status">Total no disponible</span>
              <Button variant="ghost" size="sm" disabled={countsFetching} onClick={() => void refetchCounts()}>
                Reintentar conteo
              </Button>
            </>
          ) : <span>Total en papelera <strong>{totalPapelera}</strong></span>}
        </div>
      </div>

      <Card>
        <CardContent className="p-0">
          {isError ? (
            <ErrorState className="m-4" onRetry={() => void refetch()} />
          ) : (
          <ResponsiveDataTable
            columns={columns}
            data={rows}
            isLoading={isLoading}
            rowKey={(r) => r.id}
            emptyMessage={categoria ? `Sin registros eliminados en «${categoria}».` : "Sin registros eliminados en esta categoría."}
            density={TABLE_DENSITY.listado}
            mobileCard={(r) => {
              const ocupado = restore.isPending || purge.isPending;
              return (
                <div className="space-y-2 text-body-sm">
                  <p className="font-medium break-words">{r.label}</p>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-label text-muted-foreground">
                    <span className="tabular-nums">{formatFechaSegura(r.deleted_at, "dd/MM/yyyy HH:mm")}</span>
                    <span className="truncate">{r.deleted_by_email ?? (r.deleted_by ? r.deleted_by.slice(0, 8) : "—")}</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="outline" className="min-h-11" onClick={() => { if (!ocupado) restore.mutate(r.id); }} disabled={ocupado}>
                      <RotateCcw className="size-3.5 mr-1" /> Restaurar
                    </Button>
                    <Button size="sm" variant="destructive" className="min-h-11" onClick={() => setPurgeTarget(r)} disabled={ocupado}>
                      <X className="size-3.5 mr-1" /> Purgar
                    </Button>
                  </div>
                </div>
              );
            }}
          />
          )}
        </CardContent>
      </Card>

      <PapeleraPaginacion page={page} canNext={canNext} totalTabla={totalTabla} pageSize={pageSize} isLoading={isLoading} onChange={setPage} />

      <DoubleConfirmDeleteDialog
        open={!!purgeTarget}
        onOpenChange={(v) => { if (!v && !purge.isPending) setPurgeTarget(null); }}
        entityName={purgeTarget ? `«${purgeTarget.label}»` : "este registro"}
        description="El registro se eliminará definitivamente de la base de datos. Esta acción no se puede deshacer."
        finalDescription="Una vez purgado no podrás recuperarlo desde la papelera. ¿Continuar?"
        confirmLabel="Eliminar definitivamente"
        isPending={purge.isPending}
        onConfirm={async () => {
          if (!purgeTarget || purge.isPending) return;
          try {
            await purge.mutateAsync(purgeTarget.id);
            setPurgeTarget(null);
          } catch { /* el hook notifica el error */ }
        }}
      />
    </PageContainer>
  );
}
